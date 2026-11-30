import { normalizeSongText } from "./sources/match";

/** Filtros da biblioteca da igreja (puro: a página filtra a lista já autorizada pela RLS). */
export interface LibraryFilters {
  readonly q: string;
  readonly key: string | null;
  readonly artist: string | null;
  readonly collectionId: string | null;
  readonly favoritesOnly: boolean;
}

export interface FilterableSong { readonly id: string; readonly title: string; readonly artist: string | null; readonly default_key: string | null; readonly album: string | null; readonly tags: readonly string[] }

export function filterSongs<T extends FilterableSong>(songs: readonly T[], f: LibraryFilters, ctx: { favorites: ReadonlySet<string>; collectionSongIds: ReadonlySet<string> | null }): readonly T[] {
  const terms = normalizeSongText(f.q).split(" ").filter((t) => t !== "");
  const artist = f.artist === null ? null : normalizeSongText(f.artist);
  return songs.filter((s) => {
    if (f.favoritesOnly && !ctx.favorites.has(s.id)) return false;
    if (ctx.collectionSongIds !== null && !ctx.collectionSongIds.has(s.id)) return false;
    if (f.key !== null && s.default_key !== f.key) return false;
    if (artist !== null && normalizeSongText(s.artist ?? "") !== artist) return false;
    if (terms.length === 0) return true;
    const hay = normalizeSongText(`${s.title} ${s.artist ?? ""} ${s.album ?? ""} ${s.tags.join(" ")}`);
    return terms.every((t) => hay.includes(t));
  });
}

/** Lista de artistas para o filtro (sem repetição por acento/caixa), em ordem alfabética. */
export function artistOptions(songs: readonly FilterableSong[]): readonly string[] {
  const seen = new Map<string, string>();
  for (const s of songs) if (s.artist !== null && s.artist.trim() !== "") { const k = normalizeSongText(s.artist); if (!seen.has(k)) seen.set(k, s.artist.trim()); }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
}
