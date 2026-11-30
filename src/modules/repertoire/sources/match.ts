/**
 * Comparação de músicas por título/artista (pura). Usada para detectar duplicidade no repertório da igreja e
 * para achar a música na Biblioteca aberta antes de consultar fontes externas.
 */

/** Minúsculas, sem acentos, sem pontuação e sem complementos de gravação ("(Ao Vivo)", "feat. X", "Playback"). */
export function normalizeSongText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/\((?:[^)]*\b(?:ao vivo|live|ac[uú]stico|acoustic|playback|official|oficial|clipe|video|lyric|letra|feat|part)\b[^)]*)\)/g, " ")
    .replace(/\[(?:[^\]]*)\]/g, " ")
    .replace(/\s+[-–|]\s+(?:ao vivo|live|ac[uú]stico|playback|clipe oficial|video oficial|lyric video)\b.*$/g, " ")
    .replace(/\b(?:feat|ft|part)\.?\s+.*$/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type MatchStrength = "exact" | "title" | "none";

/**
 * exact: mesmo título e mesmo artista (normalizados); title: mesmo título e um dos artistas ausente ou diferente.
 * Títulos curtos demais (≤ 2 letras) nunca casam: evita falso positivo.
 */
export function compareSongs(a: { title: string; artist: string | null }, b: { title: string; artist: string | null }): MatchStrength {
  const ta = normalizeSongText(a.title);
  const tb = normalizeSongText(b.title);
  if (ta.length <= 2 || ta !== tb) return "none";
  const aa = a.artist === null ? "" : normalizeSongText(a.artist);
  const ab = b.artist === null ? "" : normalizeSongText(b.artist);
  return aa !== "" && aa === ab ? "exact" : "title";
}

export interface SongCandidate { readonly id: string; readonly title: string; readonly artist: string | null }

/** Melhores correspondências primeiro (exatas antes de só título), no máximo `limit`. */
export function findMatches<T extends SongCandidate>(target: { title: string; artist: string | null }, candidates: readonly T[], limit = 5): readonly (T & { readonly strength: Exclude<MatchStrength, "none"> })[] {
  const out: (T & { strength: Exclude<MatchStrength, "none"> })[] = [];
  for (const c of candidates) {
    const strength = compareSongs(target, c);
    if (strength !== "none") out.push({ ...c, strength });
  }
  return out.sort((x, y) => (x.strength === y.strength ? 0 : x.strength === "exact" ? -1 : 1)).slice(0, limit);
}
