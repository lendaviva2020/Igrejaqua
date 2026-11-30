import "server-only";
import { z } from "zod";
import { extractSongFromHtml, extractSongFromText, decodeEntities, type ImportWarning } from "../import/extract";
import { fetchPublicPage, PageFetchError, type FetchFailure } from "../import/safe-fetch";
import { findSpotifyTrackId, parseSpotifyLink, readSpotifyTrackPage, spotifyOEmbedUrl, spotifyTrackUrl } from "../import/spotify";
import { splitVideoTitle, youTubeOEmbedUrl, youTubeVideoId, youTubeWatchUrl } from "../import/youtube";
import { detectSource, type DetectedSource, type SongSourceType } from "./detect";

/**
 * Motor de adaptadores de fontes (Smart Song Finder). Cada adaptador é independente e declara o que pode fazer:
 *   canHandle(url)                 — reconhece o link (sem rede);
 *   identify(url)                  — descobre título/artista pelos meios públicos permitidos;
 *   retrieveAuthorizedContent(url) — traz a cifra SÓ se houver meio autorizado; senão responde "not_authorized";
 *   normalize(...)                 — entrega o resultado no formato único do importador.
 * Nenhum adaptador contorna CAPTCHA, anti-robô, login ou paywall, nem usa proxy: o acesso de rede passa sempre por
 * fetchPublicPage (anti-SSRF, 8 s, 1,5 MB, 3 redirecionamentos validados).
 */

export type PermissionStatus = "identification_only" | "user_provided" | "public_domain";

export interface SourceIdentity {
  readonly title: string | null;
  readonly artist: string | null;
  readonly album: string | null;
  readonly key: string | null;
  readonly bpm: number | null;
  readonly capo: number | null;
}

export type ContentOutcome =
  | { readonly kind: "chords"; readonly chordpro: string; readonly identity: Partial<SourceIdentity>; readonly warnings: readonly ImportWarning[] }
  | { readonly kind: "no_chords"; readonly reason: "media" | "page_without_chords" }
  | { readonly kind: "not_authorized" }
  | { readonly kind: "failed"; readonly failure: FetchFailure | "unexpected" };

export interface SourceResult {
  readonly sourceType: SongSourceType;
  readonly sourceLabel: string;
  readonly sourceHost: string;
  /** Link da página de origem (atribuição). */
  readonly sourceUrl: string;
  /** Link para ouvir (vídeo/áudio), salvo como referência da música. */
  readonly referenceUrl: string | null;
  readonly identity: SourceIdentity;
  readonly content: ContentOutcome;
  readonly permission: PermissionStatus;
}

export interface SongSourceAdapter {
  readonly type: SongSourceType;
  canHandle(detected: Extract<DetectedSource, { ok: true }>): boolean;
  identify(detected: Extract<DetectedSource, { ok: true }>): Promise<SourceIdentity | null>;
  retrieveAuthorizedContent(detected: Extract<DetectedSource, { ok: true }>): Promise<ContentOutcome>;
  normalize(detected: Extract<DetectedSource, { ok: true }>, identity: SourceIdentity | null, content: ContentOutcome): SourceResult;
}

const EMPTY_IDENTITY: SourceIdentity = { title: null, artist: null, album: null, key: null, bpm: null, capo: null };

function base(detected: Extract<DetectedSource, { ok: true }>, identity: SourceIdentity | null, content: ContentOutcome, extra: { referenceUrl: string | null; permission: PermissionStatus }): SourceResult {
  return { sourceType: detected.type, sourceLabel: detected.label, sourceHost: detected.host, sourceUrl: detected.url, identity: identity ?? EMPTY_IDENTITY, content, ...extra };
}

// ===== YouTube: título e canal pelo oEmbed oficial (vídeo não tem cifra) =====
const OEmbedSchema = z.object({ title: z.string().min(1).max(500), author_name: z.string().max(200).optional() });

export const youTubeAdapter: SongSourceAdapter = {
  type: "youtube",
  canHandle: (d) => d.type === "youtube",
  async identify(d) {
    const id = youTubeVideoId(d.url);
    if (id === null) return null;
    const page = await fetchPublicPage(youTubeOEmbedUrl(id), { allowJson: true });
    const data = OEmbedSchema.safeParse(JSON.parse(page.body));
    if (!data.success) return null;
    const { title, artist } = splitVideoTitle(data.data.title, data.data.author_name ?? null);
    return { ...EMPTY_IDENTITY, title, artist };
  },
  retrieveAuthorizedContent: async () => ({ kind: "no_chords", reason: "media" }),
  normalize(d, identity, content) {
    const id = youTubeVideoId(d.url);
    return base(d, identity, content, { referenceUrl: id === null ? null : youTubeWatchUrl(id), permission: "identification_only" });
  },
};

// ===== Spotify: meta tags da página pública da faixa; oEmbed oficial como reserva =====
const SpotifyOEmbedSchema = z.object({ title: z.string().min(1).max(500) });

async function spotifyTrackId(url: string): Promise<string | null> {
  const link = parseSpotifyLink(url);
  if (link === null || link.kind === "not-a-track") return null;
  if (link.kind === "track") return link.id;
  try {
    const page = await fetchPublicPage(url);
    const direct = parseSpotifyLink(page.url);
    return direct?.kind === "track" ? direct.id : findSpotifyTrackId(page.body);
  } catch {
    return null;
  }
}

export const spotifyAdapter: SongSourceAdapter = {
  type: "spotify",
  canHandle: (d) => d.type === "spotify",
  async identify(d) {
    const id = await spotifyTrackId(d.url);
    if (id === null) return null;
    let title: string | null = null;
    let artist: string | null = null;
    try {
      const page = await fetchPublicPage(spotifyTrackUrl(id));
      ({ title, artist } = readSpotifyTrackPage(page.body, decodeEntities));
    } catch (e) {
      if (!(e instanceof PageFetchError)) throw e;
    }
    if (title === null) {
      const oembed = await fetchPublicPage(spotifyOEmbedUrl(id), { allowJson: true });
      const parsed = SpotifyOEmbedSchema.safeParse(JSON.parse(oembed.body));
      if (parsed.success) title = decodeEntities(parsed.data.title).trim().slice(0, 200) || null;
    }
    return title === null ? null : { ...EMPTY_IDENTITY, title, artist };
  },
  retrieveAuthorizedContent: async () => ({ kind: "no_chords", reason: "media" }),
  normalize(d, identity, content) {
    const link = parseSpotifyLink(d.url);
    return base(d, identity, content, { referenceUrl: link?.kind === "track" ? spotifyTrackUrl(link.id) : null, permission: "identification_only" });
  },
};

// ===== Cifra Club e Letras: identificação pelo endereço; sem meio autorizado de importação =====
function slugAdapter(type: "cifraclub" | "letras"): SongSourceAdapter {
  return {
    type,
    canHandle: (d) => d.type === type,
    identify: async (d) => (d.identity.title === null ? null : { ...EMPTY_IDENTITY, title: d.identity.title, artist: d.identity.artist }),
    // Sem API pública nem licença de reprodução: nada é baixado. A cifra entra pela colagem da própria igreja.
    retrieveAuthorizedContent: async () => ({ kind: "not_authorized" }),
    normalize: (d, identity, content) => base(d, identity, content, { referenceUrl: null, permission: "identification_only" }),
  };
}
export const cifraClubAdapter = slugAdapter("cifraclub");
export const letrasAdapter = slugAdapter("letras");

// ===== Página genérica: leitura segura; o conteúdo fica sob responsabilidade da igreja (user_provided) =====
export const genericAdapter: SongSourceAdapter = {
  type: "generic",
  canHandle: (d) => d.type === "generic",
  identify: async () => null,
  async retrieveAuthorizedContent(d) {
    let page;
    try {
      page = await fetchPublicPage(d.url);
    } catch (e) {
      if (e instanceof PageFetchError) return e.reason === "refused" ? { kind: "not_authorized" } : { kind: "failed", failure: e.reason };
      return { kind: "failed", failure: "unexpected" };
    }
    const isHtml = page.contentType === "" || page.contentType.includes("html") || /^\s*<(!doctype|html)/i.test(page.body);
    const song = isHtml ? extractSongFromHtml(page.body) : extractSongFromText(page.body);
    if (song.chordpro === "") return { kind: "no_chords", reason: "page_without_chords" };
    return { kind: "chords", chordpro: song.chordpro, identity: { title: song.title, artist: song.artist, key: song.key, bpm: song.bpm, capo: song.capo }, warnings: song.warnings };
  },
  normalize(d, identity, content) {
    const merged: SourceIdentity = content.kind === "chords" ? { ...EMPTY_IDENTITY, ...identity, ...stripNulls(content.identity) } : identity ?? EMPTY_IDENTITY;
    return base(d, merged, content, { referenceUrl: null, permission: content.kind === "chords" ? "user_provided" : "identification_only" });
  },
};

function stripNulls(identity: Partial<SourceIdentity>): Partial<SourceIdentity> {
  return Object.fromEntries(Object.entries(identity).filter(([, v]) => v !== null && v !== undefined)) as Partial<SourceIdentity>;
}

/** Ordem importa: o primeiro que reconhece o link responde. */
export const SOURCE_ADAPTERS: readonly SongSourceAdapter[] = [youTubeAdapter, spotifyAdapter, cifraClubAdapter, letrasAdapter, genericAdapter];

export type ResolveFailure = { readonly kind: "invalid"; readonly detected: Extract<DetectedSource, { ok: false }> } | { readonly kind: "identify_failed"; readonly failure: FetchFailure | "unexpected"; readonly detected: Extract<DetectedSource, { ok: true }> };

/** Executa o adaptador da fonte: identifica e, se houver meio autorizado, traz a cifra. Nunca grava nada. */
export async function resolveSongLink(raw: string, adapters: readonly SongSourceAdapter[] = SOURCE_ADAPTERS): Promise<{ ok: true; result: SourceResult } | { ok: false; error: ResolveFailure }> {
  const detected = detectSource(raw);
  if (!detected.ok) return { ok: false, error: { kind: "invalid", detected } };
  const adapter = adapters.find((a) => a.canHandle(detected));
  if (adapter === undefined) return { ok: false, error: { kind: "invalid", detected: { ok: false, reason: "not_url" } } };

  let identity: SourceIdentity | null = null;
  try {
    identity = await adapter.identify(detected);
  } catch (e) {
    const failure = e instanceof PageFetchError ? e.reason : e instanceof SyntaxError ? "network" : "unexpected";
    if (failure === "unexpected") console.error("song_source_identify_unexpected", adapter.type, e instanceof Error ? e.name : "unknown");
    // Mídia sem identificação não tem mais nada a oferecer; páginas ainda podem trazer a cifra.
    if (detected.retrieval === "metadata") return { ok: false, error: { kind: "identify_failed", failure, detected } };
  }
  const content = await adapter.retrieveAuthorizedContent(detected);
  return { ok: true, result: adapter.normalize(detected, identity, content) };
}
