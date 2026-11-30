import { ChordProError, parseChordPro } from "@/lib/chords/chordpro";

/**
 * Conferência determinística da "Cifra com IA" (AI_ENGINE §4). Nada aqui conserta a saída do modelo:
 * ou ela passa inteira, ou é recusada com o motivo.
 *
 * Regra de direitos autorais: a IA nunca é fonte de letra. Com letra colada pela igreja, a letra da saída tem de
 * ser palavra por palavra a mesma; sem letra, a saída só pode ter acordes, rótulos curtos e marcações de repetição.
 */

/** Acorde em notação usual: C, F#m7, Bb/D, Gsus4, Am7(b5), E7(9), C°, Dmaj7, A2. */
const CHORD = /^[A-G](?:#|b)?(?:m(?!aj)|maj|min|dim|aug|sus|add|°|º|\+)?[0-9]{0,2}(?:(?:maj|sus|add|m|b|#)[0-9]{1,2})*(?:\([^)\s]{1,8}\))?(?:\/[A-G](?:#|b)?)?$/;
const CHORD_TOKEN = /\[([^\]\n]{1,20})\]/g;
const DIRECTIVE = /^\{\s*[a-zA-Z_]+\s*(?::.*)?\}$/;
/** O que pode sobrar numa linha "só de acordes": separadores de compasso, repetições (2x), pausas. */
const NON_LYRIC_LEFTOVER = /^[\s|/\\\-–.:x×0-9()%]*$/i;
const MAX_COMMENT = 40;

export type ChordCheck =
  | { readonly ok: true; readonly chordpro: string; readonly chordCount: number }
  | { readonly ok: false; readonly reason: "invalid" | "bad_chord" | "lyrics_changed" | "lyrics_invented" | "no_chords"; readonly detail: string };

/** Palavras da letra, sem acentuação de pontuação e caixa: compara conteúdo, não formatação. */
export function lyricWords(text: string): string[] {
  return text
    .normalize("NFC")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^\p{L}\p{N}'\s-]+/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[-']+|[-']+$/g, ""))
    .filter((w) => w.length > 0);
}

/** Letra de uma cifra ChordPro: tira acordes e diretivas (inclusive {comment}). */
export function lyricsOf(chordpro: string): string {
  return chordpro
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => !DIRECTIVE.test(line.trim()))
    .map((line) => line.replace(CHORD_TOKEN, ""))
    .join("\n");
}

function sameWords(a: readonly string[], b: readonly string[]): number | null {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i += 1) if (a[i] !== b[i]) return i;
  return null;
}

export function checkChordDraft(chordpro: string, providedLyrics: string | null): ChordCheck {
  const text = chordpro.replace(/\r\n?/g, "\n").trim();
  try {
    parseChordPro(text);
  } catch (e) {
    return { ok: false, reason: "invalid", detail: e instanceof ChordProError ? e.message : "ChordPro inválido" };
  }

  const chords = [...text.matchAll(CHORD_TOKEN)].map((m) => (m[1] ?? "").trim());
  if (chords.length === 0) return { ok: false, reason: "no_chords", detail: "nenhum acorde" };
  const bad = chords.find((c) => !CHORD.test(c));
  if (bad !== undefined) return { ok: false, reason: "bad_chord", detail: `acorde não reconhecido: ${bad.slice(0, 20)}` };

  for (const line of text.split("\n")) {
    const comment = /^\{\s*(?:comment|c)\s*:\s*(.*)\}$/i.exec(line.trim());
    if (comment !== null && (comment[1] ?? "").length > MAX_COMMENT) return { ok: false, reason: "lyrics_invented", detail: "comentário longo demais" };
  }

  if (providedLyrics !== null) {
    const expected = lyricWords(providedLyrics);
    const got = lyricWords(lyricsOf(text));
    const diff = sameWords(expected, got);
    if (diff !== null) return { ok: false, reason: "lyrics_changed", detail: `palavra ${diff + 1}: esperado "${expected[diff] ?? "(fim)"}", veio "${got[diff] ?? "(fim)"}"` };
  } else {
    const leftover = lyricsOf(text).split("\n").find((line) => !NON_LYRIC_LEFTOVER.test(line));
    if (leftover !== undefined) return { ok: false, reason: "lyrics_invented", detail: "texto fora dos acordes" };
  }
  return { ok: true, chordpro: text, chordCount: chords.length };
}
