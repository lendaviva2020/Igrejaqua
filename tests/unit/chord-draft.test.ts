import { describe, expect, it } from "vitest";
import { checkChordDraft, lyricWords } from "@/lib/ai/validators/chords";

const LYRICS = "Grande é o Senhor\ne mui digno de louvor";

describe("checkChordDraft — com letra colada pela igreja", () => {
  it("aceita quando só acordes e seções foram acrescentados", () => {
    const r = checkChordDraft("{start_of_verse}\n[G]Grande é o [D]Senhor\ne mui [Em]digno de [C]louvor\n{end_of_verse}", LYRICS);
    expect(r).toMatchObject({ ok: true, chordCount: 4 });
  });
  it("aceita pontuação e caixa diferentes", () => {
    expect(checkChordDraft("[G]grande é o Senhor,\n[C]E mui digno de louvor!", LYRICS).ok).toBe(true);
  });
  it("recusa se a IA trocou uma palavra", () => {
    const r = checkChordDraft("[G]Grande é o [D]Deus\ne mui digno de louvor", LYRICS);
    expect(r).toMatchObject({ ok: false, reason: "lyrics_changed" });
  });
  it("recusa se a IA acrescentou versos", () => {
    const r = checkChordDraft("[G]Grande é o Senhor\ne mui digno de louvor\n[C]Santo, santo é o Senhor", LYRICS);
    expect(r).toMatchObject({ ok: false, reason: "lyrics_changed" });
  });
});

describe("checkChordDraft — sem letra (só harmonia)", () => {
  it("aceita linhas só de acordes, compassos e repetições", () => {
    const r = checkChordDraft("{start_of_verse: Verso}\n[G] [D] | [Em] [C] (2x)\n{end_of_verse}\n{comment: Refrão}\n[C] [G/B] [Am7] [D4]", null);
    expect(r.ok).toBe(true);
  });
  it("recusa letra inventada pela IA", () => {
    const r = checkChordDraft("[G]Grande é o [D]Senhor", null);
    expect(r).toMatchObject({ ok: false, reason: "lyrics_invented" });
  });
  it("recusa letra escondida em comentário longo", () => {
    const r = checkChordDraft("{comment: Grande é o Senhor e mui digno de louvor na cidade}\n[G] [D]", null);
    expect(r).toMatchObject({ ok: false, reason: "lyrics_invented" });
  });
});

describe("checkChordDraft — acordes", () => {
  it("aceita notações usuais", () => {
    expect(checkChordDraft("[C] [F#m7] [Bb/D] [Gsus4] [Am7(b5)] [E7(9)] [C°] [Dmaj7] [A2] [D4]", null).ok).toBe(true);
  });
  it("recusa texto que não é acorde entre colchetes", () => {
    expect(checkChordDraft("[Refrão] [G]", null)).toMatchObject({ ok: false, reason: "bad_chord" });
  });
  it("recusa saída sem acorde nenhum", () => {
    expect(checkChordDraft("{comment: Verso}", null)).toMatchObject({ ok: false, reason: "no_chords" });
  });
});

describe("lyricWords", () => {
  it("normaliza caixa e pontuação, mantém acentos", () => {
    expect(lyricWords("Grande É o SENHOR, aleluia!")).toEqual(["grande", "é", "o", "senhor", "aleluia"]);
  });
});
