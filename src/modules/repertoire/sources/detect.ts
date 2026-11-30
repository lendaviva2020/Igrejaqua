import { parseSpotifyLink } from "../import/spotify";
import { youTubeVideoId } from "../import/youtube";

/**
 * Detecção da fonte de um link (pura: roda no navegador e no servidor, sem rede).
 * Cada fonte declara o que o IGREJAQUA pode fazer com ela:
 *  - "metadata": só identifica a música por API/metadado público (YouTube oEmbed, Spotify): vídeo/áudio não têm cifra;
 *  - "identify_only": o site não oferece meio autorizado de importação (Cifra Club, Letras): a música é identificada
 *    pelo próprio endereço, nada é baixado, e a cifra entra por colagem feita pela igreja;
 *  - "page": página genérica que o servidor tenta ler de forma segura; se o site recusar, cai para a colagem.
 */

export type SongSourceType = "youtube" | "spotify" | "cifraclub" | "letras" | "generic" | "manual" | "library" | "ai";
export type SourceRetrieval = "metadata" | "identify_only" | "page";

export interface UrlIdentity {
  readonly title: string | null;
  readonly artist: string | null;
}

export type DetectedSource =
  | { readonly ok: true; readonly type: SongSourceType; readonly label: string; readonly host: string; readonly retrieval: SourceRetrieval; readonly identity: UrlIdentity; readonly url: string }
  | { readonly ok: false; readonly reason: "empty" | "not_url" | "not_https" | "credentials" | "spotify_not_track" };

const SOURCE_LABEL: Readonly<Record<SongSourceType, string>> = {
  youtube: "YouTube", spotify: "Spotify", cifraclub: "Cifra Club", letras: "Letras.mus.br", generic: "Página da web",
  manual: "Colada pela igreja", library: "Biblioteca aberta", ai: "Cifra com IA",
};

export function sourceLabel(type: SongSourceType): string {
  return SOURCE_LABEL[type];
}

/** "aline-barros" → "Aline Barros"; mantém partículas em minúsculo ("de", "da"…) exceto no início. */
export function titleFromSlug(slug: string): string | null {
  let decoded: string;
  try { decoded = decodeURIComponent(slug); } catch { return null; }
  const words = decoded.replace(/\.html?$/i, "").split(/[-_+]+/).map((w) => w.trim()).filter((w) => /^[\p{L}\p{N}']{1,40}$/u.test(w));
  if (words.length === 0 || words.length > 20) return null;
  const small = new Set(["de", "da", "do", "das", "dos", "e", "o", "a", "os", "as", "em", "no", "na", "nos", "nas", "pra", "para", "com"]);
  return words.map((w, i) => (i > 0 && small.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toLocaleUpperCase("pt-BR") + w.slice(1).toLocaleLowerCase("pt-BR"))).join(" ").slice(0, 200);
}

/** /artista/musica/ (Cifra Club e Letras usam o mesmo padrão; ignora páginas que não são de música). */
function slugIdentity(pathname: string, reservedFirst: ReadonlySet<string>): UrlIdentity {
  const parts = pathname.split("/").filter((p) => p !== "");
  if (parts.length < 2 || reservedFirst.has((parts[0] ?? "").toLowerCase())) return { title: null, artist: null };
  return { artist: titleFromSlug(parts[0] ?? ""), title: titleFromSlug(parts[1] ?? "") };
}

const CIFRACLUB_RESERVED = new Set(["blog", "academy", "aprenda", "contribuicoes", "estilos", "top", "mais-acessadas", "dicionario-de-acordes", "afinador", "metronomo", "login", "busca", "videoaulas"]);
const LETRAS_RESERVED = new Set(["blog", "mais-acessadas", "estilos", "top", "login", "busca", "traducao"]);

export function detectSource(raw: string): DetectedSource {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: false, reason: "empty" };
  let url: URL;
  try { url = new URL(trimmed); } catch { return { ok: false, reason: "not_url" }; }
  if (url.protocol !== "https:") return { ok: false, reason: "not_https" };
  if (url.username !== "" || url.password !== "") return { ok: false, reason: "credentials" };
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const base = { ok: true as const, host, url: url.toString() };

  if (youTubeVideoId(trimmed) !== null) return { ...base, type: "youtube", label: SOURCE_LABEL.youtube, retrieval: "metadata", identity: { title: null, artist: null } };
  const spotify = parseSpotifyLink(trimmed);
  if (spotify !== null) {
    if (spotify.kind === "not-a-track") return { ok: false, reason: "spotify_not_track" };
    return { ...base, type: "spotify", label: SOURCE_LABEL.spotify, retrieval: "metadata", identity: { title: null, artist: null } };
  }
  if (host === "cifraclub.com.br" || host.endsWith(".cifraclub.com.br") || host === "cifraclub.com") {
    return { ...base, type: "cifraclub", label: SOURCE_LABEL.cifraclub, retrieval: "identify_only", identity: slugIdentity(url.pathname, CIFRACLUB_RESERVED) };
  }
  if (host === "letras.mus.br" || host.endsWith(".letras.mus.br") || host === "letras.com") {
    return { ...base, type: "letras", label: SOURCE_LABEL.letras, retrieval: "identify_only", identity: slugIdentity(url.pathname, LETRAS_RESERVED) };
  }
  return { ...base, type: "generic", label: SOURCE_LABEL.generic, retrieval: "page", identity: { title: null, artist: null } };
}

export const DETECT_ERROR_TEXT: Readonly<Record<Extract<DetectedSource, { ok: false }>["reason"], string>> = {
  empty: "Cole o link da música.",
  not_url: "Isso não parece um link. Copie o endereço completo, começando com https://.",
  not_https: "Use um link seguro, que comece com https://.",
  credentials: "Links com usuário e senha não são aceitos.",
  spotify_not_track: "Esse link do Spotify não é de uma música. Abra a música e use Compartilhar → Copiar link da música.",
};
