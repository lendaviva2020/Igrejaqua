"use server";

import { z } from "zod";
import { resolveChurchContext } from "@/lib/auth/context";
import { ChordProError, parseChordPro } from "@/lib/chords/chordpro";
import { can } from "@/lib/permissions/capabilities";
import { fail, ok, type Result } from "@/lib/result";
import { allow } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ImportWarning } from "./import/extract";
import type { FetchFailure } from "./import/safe-fetch";
import { libraryCandidates, searchLibrary } from "./library/catalog";
import { listSongs } from "./queries";
import { resolveSongLink, type PermissionStatus, type SourceIdentity } from "./sources/adapters";
import { DETECT_ERROR_TEXT, type SongSourceType } from "./sources/detect";
import { findMatches, normalizeSongText } from "./sources/match";

/**
 * Smart Song Finder (ETAPAS 1–9 do fluxo): identifica a fonte, procura a música no repertório da igreja
 * (duplicidade) e na Biblioteca aberta, consulta o adaptador autorizado e devolve tudo para REVISÃO.
 * Nada é salvo aqui: a gravação só acontece em createSongAction, com confirmação explícita e declaração de direitos.
 */

export type FinderStatus = "chords_found" | "identified" | "not_authorized" | "no_chords" | "not_identified";

export interface DuplicateSong { readonly id: string; readonly title: string; readonly artist: string | null; readonly strength: "exact" | "title" }
export interface LibraryMatch { readonly id: string; readonly title: string; readonly artist: string | null; readonly key: string; readonly hasChords: boolean; readonly licenseLabel: string; readonly strength: "exact" | "title" }

export interface FinderResult {
  readonly source: { readonly type: SongSourceType; readonly label: string; readonly host: string; readonly url: string } | null;
  readonly status: FinderStatus;
  readonly identity: SourceIdentity;
  /** ChordPro pronto para revisão ("" quando não há cifra autorizada). Nunca é inventado. */
  readonly chordpro: string;
  readonly warnings: readonly ImportWarning[];
  readonly permission: PermissionStatus;
  readonly referenceUrl: string | null;
  readonly duplicates: readonly DuplicateSong[];
  readonly libraryMatches: readonly LibraryMatch[];
}

const FAILURE_MESSAGE: Readonly<Record<FetchFailure | "unexpected", string>> = {
  "invalid-url": "Use um link completo que comece com https://.",
  "blocked-address": "Esse endereço não pode ser acessado. Use o link público da página da música.",
  refused: "Esse site não permite leitura automática. Cole a cifra para continuar.",
  timeout: "A página demorou demais para responder. Tente de novo em instantes.",
  "too-large": "A página é grande demais para ser importada.",
  "unsupported-type": "Esse link não é uma página de texto. Use o link da página da cifra.",
  "http-error": "A página não abriu (o site respondeu com erro). Confira o link.",
  "too-many-redirects": "O link redireciona vezes demais. Use o endereço final da página.",
  network: "Não foi possível abrir a página. Confira o link e tente de novo.",
  unexpected: "Não foi possível ler esse link agora. Tente de novo ou cole a cifra.",
};

const LinkSchema = z.object({ url: z.string().trim().min(8, "Cole o link da música").max(2048, "Link longo demais") }).strict();

const IMPORT_STATUS: Readonly<Record<FinderStatus, "identified" | "chords_found" | "no_chords" | "refused" | "failed">> = {
  chords_found: "chords_found", identified: "identified", not_authorized: "refused", no_chords: "no_chords", not_identified: "failed",
};

/** Registro de auditoria (sem conteúdo). Falha no registro não impede a importação. */
async function logImport(row: { churchId: string; userId: string; url: string | null; query: string | null; sourceType: SongSourceType; status: "identified" | "chords_found" | "no_chords" | "refused" | "failed" | "library_match"; errorCode: string | null }): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("song_imports").insert({
    church_id: row.churchId, user_id: row.userId, submitted_url: row.url, query: row.query, source_type: row.sourceType, import_status: row.status, error_code: row.errorCode,
  });
  if (error) console.error("song_import_log_failed", error.code);
}

async function matchesFor(churchId: string, title: string | null, artist: string | null): Promise<{ duplicates: readonly DuplicateSong[]; libraryMatches: readonly LibraryMatch[] }> {
  if (title === null || normalizeSongText(title).length <= 2) return { duplicates: [], libraryMatches: [] };
  const target = { title, artist };
  const church = await listSongs(churchId);
  const duplicates = findMatches(target, church.map((s) => ({ id: s.id, title: s.title, artist: s.artist })), 3).map((d) => ({ id: d.id, title: d.title, artist: d.artist, strength: d.strength }));
  const libraryMatches = findMatches(target, libraryCandidates(), 3);
  return { duplicates, libraryMatches };
}

/** ETAPAS 1–9 por link. */
export async function findSongByLinkAction(input: unknown): Promise<Result<FinderResult>> {
  const parsed = LinkSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Link inválido.", { url: parsed.error.issues.map((i) => i.message) });
  const ctx = await resolveChurchContext();
  if (!can(ctx, "repertoire.manage")) return fail("FORBIDDEN", "Você não pode gerenciar o repertório.");
  // Cada busca abre páginas externas a partir do servidor: limite por pessoa.
  if (!(await allow(`song-import:${ctx.userId}`, 30, 3600))) return fail("RATE_LIMITED", "Muitas buscas seguidas. Aguarde alguns minutos.");

  const resolved = await resolveSongLink(parsed.data.url);
  if (!resolved.ok) {
    if (resolved.error.kind === "invalid") {
      const message = DETECT_ERROR_TEXT[resolved.error.detected.reason];
      return fail("VALIDATION", message, { url: [message] });
    }
    await logImport({ churchId: ctx.churchId, userId: ctx.userId, url: resolved.error.detected.url, query: null, sourceType: resolved.error.detected.type, status: "failed", errorCode: resolved.error.failure });
    const message = resolved.error.failure === "refused" || resolved.error.failure === "http-error"
      ? `Não conseguimos identificar a música por esse link do ${resolved.error.detected.label}. Confira se é público, ou pesquise pelo nome.`
      : FAILURE_MESSAGE[resolved.error.failure];
    return fail("UNAVAILABLE", message, { fallback: ["paste"] });
  }

  const r = resolved.result;
  let chordpro = "";
  let warnings: readonly ImportWarning[] = [];
  let status: FinderStatus;
  switch (r.content.kind) {
    case "chords": {
      try {
        parseChordPro(r.content.chordpro);
        chordpro = r.content.chordpro;
        warnings = r.content.warnings;
        status = "chords_found";
      } catch (e) {
        if (!(e instanceof ChordProError)) throw e;
        status = "no_chords";
      }
      break;
    }
    case "no_chords": status = r.identity.title === null ? "not_identified" : r.content.reason === "media" ? "identified" : "no_chords"; break;
    case "not_authorized": status = "not_authorized"; break;
    case "failed": {
      await logImport({ churchId: ctx.churchId, userId: ctx.userId, url: r.sourceUrl, query: null, sourceType: r.sourceType, status: "failed", errorCode: r.content.failure });
      return fail("UNAVAILABLE", FAILURE_MESSAGE[r.content.failure], { fallback: ["paste"] });
    }
  }
  if (r.sourceType === "youtube" || r.sourceType === "spotify") warnings = [...warnings, "media-no-chords"];
  if (r.identity.title !== null && r.identity.artist === null) warnings = [...warnings, "artist-missing"];

  const { duplicates, libraryMatches } = await matchesFor(ctx.churchId, r.identity.title, r.identity.artist);
  await logImport({
    churchId: ctx.churchId, userId: ctx.userId, url: r.sourceUrl, query: null, sourceType: r.sourceType,
    status: libraryMatches.some((m) => m.hasChords) && status !== "chords_found" ? "library_match" : IMPORT_STATUS[status],
    errorCode: status === "not_authorized" ? "not_authorized" : null,
  });
  return ok({
    source: { type: r.sourceType, label: r.sourceLabel, host: r.sourceHost, url: r.sourceUrl },
    status, identity: r.identity, chordpro, warnings, permission: r.permission, referenceUrl: r.referenceUrl, duplicates, libraryMatches,
  });
}

// ===== Pesquisa por nome =====

const SearchSchema = z.object({ query: z.string().trim().min(2, "Digite ao menos 2 letras.").max(120) }).strict();

export interface SearchResults {
  readonly repertoire: readonly { readonly id: string; readonly title: string; readonly artist: string | null; readonly key: string | null }[];
  readonly library: readonly { readonly id: string; readonly title: string; readonly artist: string | null; readonly key: string; readonly hasChords: boolean; readonly licenseLabel: string }[];
  readonly libraryTotal: number;
}

/** Procura no repertório da igreja e na Biblioteca aberta (sem fontes externas pagas). */
export async function searchSongsAction(input: unknown): Promise<Result<SearchResults>> {
  const parsed = SearchSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Busca inválida.");
  const ctx = await resolveChurchContext();
  if (!(await allow(`song-search:${ctx.userId}`, 120, 3600))) return fail("RATE_LIMITED", "Muitas buscas seguidas. Aguarde alguns minutos.");
  const terms = normalizeSongText(parsed.data.query).split(" ").filter((t) => t !== "");
  if (terms.length === 0) return fail("VALIDATION", "Digite o nome da música ou do artista.");
  const church = await listSongs(ctx.churchId);
  const repertoire = church
    .filter((s) => { const hay = normalizeSongText(`${s.title} ${s.artist ?? ""}`); return terms.every((t) => hay.includes(t)); })
    .slice(0, 10)
    .map((s) => ({ id: s.id, title: s.title, artist: s.artist, key: s.default_key }));
  const lib = searchLibrary({ q: parsed.data.query, language: "todas", chordsOnly: false, page: 1 });
  if (can(ctx, "repertoire.manage")) {
    await logImport({ churchId: ctx.churchId, userId: ctx.userId, url: null, query: parsed.data.query, sourceType: "library", status: repertoire.length + lib.total > 0 ? "library_match" : "failed", errorCode: repertoire.length + lib.total > 0 ? null : "no_results" });
  }
  return ok({
    repertoire,
    library: lib.items.slice(0, 10).map((s) => ({ id: s.id, title: s.title, artist: s.writer, key: s.key, hasChords: s.hasChords, licenseLabel: s.licenseLabel })),
    libraryTotal: lib.total,
  });
}

