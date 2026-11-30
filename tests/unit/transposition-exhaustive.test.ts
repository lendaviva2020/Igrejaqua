import { describe, expect, it } from "vitest";
import { bracketSection, parseChordPro, serializeChordPro, transposeSong, validateChordPro } from "@/lib/chords/chordpro";
import { isValidChordName, noteToPitchClass, parseChord, transposeChord, transposeKey } from "@/lib/music-theory";

const ROOTS_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const ROOTS_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const QUALITIES = ["", "m", "7", "m7", "maj7", "9", "11", "13", "sus2", "sus4", "add9", "dim", "dim7", "aug", "5", "m7b5", "7sus4", "6", "m6", "7(9)", "º", "+"];

describe("transposição — todas as tonalidades, qualidades e inversões", () => {
  it("para cada raiz, qualidade e deslocamento: só a nota muda, o sufixo é preservado", () => {
    for (const root of [...ROOTS_SHARP, ...ROOTS_FLAT]) {
      for (const q of QUALITIES) {
        for (let n = -11; n <= 11; n += 1) {
          const out = transposeChord(`${root}${q}`, n, false);
          const parsed = parseChord(out);
          expect(parsed?.quality, `${root}${q} ${n}`).toBe(q);
          expect(noteToPitchClass(parsed?.root ?? ""), `${root}${q} ${n}`).toBe(((noteToPitchClass(root) + n) % 12 + 12) % 12);
        }
      }
    }
  });
  it("inversões e baixos acompanham a transposição", () => {
    expect(transposeChord("G/B", 2, false)).toBe("A/C#");
    expect(transposeChord("C/E", -1, true)).toBe("B/Eb");
    expect(transposeChord("Am7/G", 3, false)).toBe("Cm7/A#");
    expect(transposeChord("D/F#", 5, false)).toBe("G/B");
    for (let n = 0; n < 12; n += 1) {
      const out = parseChord(transposeChord("Cadd9/E", n, false));
      expect(((noteToPitchClass(out?.bass ?? "") - noteToPitchClass(out?.root ?? "")) % 12 + 12) % 12).toBe(4);
    }
  });
  it("ida e volta em todas as 12 distâncias devolve a mesma altura", () => {
    for (const root of ROOTS_SHARP) for (let n = 0; n < 12; n += 1) {
      const back = transposeChord(transposeChord(`${root}m7/${root}`, n, false), -n, false);
      expect(noteToPitchClass(parseChord(back)?.root ?? "")).toBe(noteToPitchClass(root));
    }
  });
  it("grafia: bemóis em tons bemolizados, sustenidos nos demais", () => {
    expect(transposeChord("C", 1, true)).toBe("Db");
    expect(transposeChord("C", 1, false)).toBe("C#");
  });
  it("tom: ±1 semitom percorre os 12 tons e volta", () => {
    let key = "G";
    for (let i = 0; i < 12; i += 1) key = transposeKey(key, 1);
    expect(key).toBe("G");
    expect(transposeKey("Em", -2)).toBe("Dm");
  });
  it("acordes não reconhecidos ficam intactos", () => {
    expect(transposeChord("N.C.", 3, false)).toBe("N.C.");
  });
});

describe("reconhecedor estrito de acordes", () => {
  it("aceita notações usuais", () => {
    for (const c of ["C", "F#m7", "Bb/D", "Gsus4", "Am7(b5)", "E7(9)", "C°", "Dmaj7", "A2", "D4", "C5", "Ebaug", "F#dim7", "G7sus4", "Cadd9/E", "Bbm", "C#m7b5", "Gm6", "E7#9"]) expect(isValidChordName(c), c).toBe(true);
  });
  it("recusa palavras e rótulos", () => {
    for (const c of ["Final", "Chorus", "Coro", "Bridge", "Estrofe", "Refrão", "H7", "Cxyz", "C//D"]) expect(isValidChordName(c), c).toBe(false);
  });
});

describe("parser — seções entre colchetes, metadados e preservação", () => {
  const SHEET = `{title: Exemplo}
{artist: Artista}
{album: Ao Vivo}
{time: 6/8}
{key: G}

[Verse]
[G]Exemplo de [D]letra
[Em]com os [C]acordes

[Refrão]
[G]Refrão da [D]música

[Final]
[C]fim`;
  it("lê artista, álbum e compasso", () => {
    const s = parseChordPro(SHEET);
    expect([s.artist, s.album, s.time, s.key]).toEqual(["Artista", "Ao Vivo", "6/8", "G"]);
  });
  it("[Verse], [Refrão] e [Final] viram seções; [C] continua acorde", () => {
    const s = parseChordPro(SHEET);
    expect(s.sections.map((x) => [x.kind, x.label])).toEqual([["verse", "Verse"], ["chorus", "Refrão"], ["outro", "Final"]]);
    expect(s.sections[2]!.lines[0]!.segments[0]).toEqual({ chord: "C", text: "fim" });
    expect(bracketSection("[C]")).toBeNull();
    expect(bracketSection("[Pré-Refrão]")).toEqual({ kind: "other", label: "Pré-Refrão" });
  });
  it("preserva espaços e a posição dos acordes", () => {
    const line = parseChordPro("  [G]Grande  é [D]o").sections[0]!.lines[0]!;
    expect(line.segments).toEqual([{ chord: null, text: "  " }, { chord: "G", text: "Grande  é " }, { chord: "D", text: "o" }]);
  });
  it("transposição da música não altera a letra", () => {
    const s = transposeSong(parseChordPro(SHEET), "G", "A");
    const text = serializeChordPro(s);
    expect(text).toContain("[A]Exemplo de [E]letra");
    expect(text).toContain("{artist: Artista}");
  });
});

describe("validação sem destruir o conteúdo", () => {
  it("aponta acorde desconhecido, diretiva desconhecida e seção aberta com a linha", () => {
    const issues = validateChordPro("{foo: bar}\n{start_of_verse}\n[G]ok [Xyz]ruim");
    expect(issues).toEqual([
      { code: "unknown_directive", line: 1, text: "foo" },
      { code: "unknown_chord", line: 3, text: "Xyz" },
      { code: "unclosed_section", line: 2, text: "verse" },
    ]);
  });
  it("sem acordes avisa; cifra válida não tem avisos", () => {
    expect(validateChordPro("só letra")).toEqual([{ code: "no_chords", line: 0, text: "" }]);
    expect(validateChordPro("[Refrão]\n[G]ok [N.C.]")).toEqual([]);
  });
});
