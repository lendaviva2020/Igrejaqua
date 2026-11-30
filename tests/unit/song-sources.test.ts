import { describe, expect, it } from "vitest";
import { detectSource, titleFromSlug } from "@/modules/repertoire/sources/detect";
import { compareSongs, findMatches, normalizeSongText } from "@/modules/repertoire/sources/match";

describe("detectSource — identificação do link", () => {
  it("YouTube e Spotify só identificam (mídia não tem cifra)", () => {
    expect(detectSource("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toMatchObject({ ok: true, type: "youtube", retrieval: "metadata" });
    expect(detectSource("https://youtu.be/dQw4w9WgXcQ")).toMatchObject({ ok: true, type: "youtube" });
    expect(detectSource("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC")).toMatchObject({ ok: true, type: "spotify", retrieval: "metadata" });
  });
  it("Cifra Club é identificado pelo endereço, sem baixar nada", () => {
    const d = detectSource("https://www.cifraclub.com.br/aline-barros/ressuscita-me/");
    expect(d).toMatchObject({ ok: true, type: "cifraclub", retrieval: "identify_only", identity: { artist: "Aline Barros", title: "Ressuscita Me" } });
    expect(detectSource("https://m.cifraclub.com.br/fernandinho/uma-nova-historia/#tabs=false")).toMatchObject({ type: "cifraclub", identity: { title: "Uma Nova Historia", artist: "Fernandinho" } });
  });
  it("páginas do Cifra Club que não são música não inventam título", () => {
    expect(detectSource("https://www.cifraclub.com.br/blog/dicas/")).toMatchObject({ type: "cifraclub", identity: { title: null, artist: null } });
    expect(detectSource("https://www.cifraclub.com.br/aline-barros/")).toMatchObject({ identity: { title: null } });
  });
  it("Letras.mus.br também só identifica", () => {
    expect(detectSource("https://www.letras.mus.br/gabriela-rocha/lugar-secreto/")).toMatchObject({ type: "letras", retrieval: "identify_only", identity: { title: "Lugar Secreto", artist: "Gabriela Rocha" } });
  });
  it("outros sites viram página genérica", () => {
    expect(detectSource("https://exemplo.org/cifras/hino-1")).toMatchObject({ ok: true, type: "generic", retrieval: "page", host: "exemplo.org" });
  });
  it("recusa links inválidos e perigosos", () => {
    expect(detectSource("")).toEqual({ ok: false, reason: "empty" });
    expect(detectSource("ressuscita-me aline barros")).toEqual({ ok: false, reason: "not_url" });
    expect(detectSource("http://www.cifraclub.com.br/a/b/")).toEqual({ ok: false, reason: "not_https" });
    expect(detectSource("javascript:alert(1)")).toMatchObject({ ok: false });
    expect(detectSource("https://user:senha@exemplo.org/x")).toEqual({ ok: false, reason: "credentials" });
    expect(detectSource("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M")).toEqual({ ok: false, reason: "spotify_not_track" });
  });
});

describe("titleFromSlug", () => {
  it("capitaliza e mantém partículas", () => {
    expect(titleFromSlug("grande-e-o-senhor")).toBe("Grande e o Senhor");
    expect(titleFromSlug("caminho-no-deserto")).toBe("Caminho no Deserto");
  });
  it("recusa slug estranho", () => {
    expect(titleFromSlug("%E0%A4%A")).toBeNull();
    expect(titleFromSlug("<script>")).toBeNull();
  });
});

describe("comparação de músicas", () => {
  it("normaliza acentos e complementos de gravação", () => {
    expect(normalizeSongText("Ressuscita-me (Ao Vivo)")).toBe("ressuscita me");
    expect(normalizeSongText("Lugar Secreto - Ao Vivo")).toBe("lugar secreto");
    expect(normalizeSongText("Bondade de Deus feat. Isaias Saad")).toBe("bondade de deus");
  });
  it("exata com mesmo artista; só título quando o artista difere ou falta", () => {
    expect(compareSongs({ title: "Ressuscita-me", artist: "Aline Barros" }, { title: "Ressuscita-me (Ao Vivo)", artist: "aline barros" })).toBe("exact");
    expect(compareSongs({ title: "Ressuscita-me", artist: null }, { title: "Ressuscita-me", artist: "Aline Barros" })).toBe("title");
    expect(compareSongs({ title: "Ressuscita-me", artist: "A" }, { title: "Outra", artist: "A" })).toBe("none");
  });
  it("títulos curtos não geram falso positivo", () => {
    expect(compareSongs({ title: "Tu", artist: null }, { title: "Tu", artist: null })).toBe("none");
  });
  it("ordena exatas primeiro", () => {
    const list = [{ id: "1", title: "Santo", artist: "B" }, { id: "2", title: "Santo", artist: "A" }];
    expect(findMatches({ title: "Santo", artist: "A" }, list).map((m) => m.id)).toEqual(["2", "1"]);
  });
});

describe("identidade do link casa com o repertório apesar de hífen/acento perdidos", () => {
  it("'Ressuscita Me' (do endereço) casa com 'Ressuscita-me'", () => {
    expect(compareSongs({ title: "Ressuscita Me", artist: "Aline Barros" }, { title: "Ressuscita-me", artist: "Aline Barros" })).toBe("exact");
    expect(compareSongs({ title: "Uma Nova Historia", artist: "Fernandinho" }, { title: "Uma Nova História", artist: "Fernandinho" })).toBe("exact");
  });
});
