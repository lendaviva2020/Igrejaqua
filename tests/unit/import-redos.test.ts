import { describe, expect, it } from "vitest";
import { elementsOf, extractSongFromHtml, removeElements } from "@/modules/repertoire/import/extract";

/** RT-001: páginas hostis não podem travar o importador (custo deve crescer de forma linear). */
describe("extrator de HTML resiste a páginas hostis", () => {
  const hostile = [
    "<meta ".repeat(130_000),
    "<script>".repeat(100_000),
    "<title".repeat(130_000),
    "<".repeat(800_000),
    "<pre>".repeat(150_000),
  ];
  for (const html of hostile) {
    it(`processa ${html.slice(0, 8)}… (${Math.round(html.length / 1024)} KB) em menos de 1 s`, () => {
      const t = performance.now();
      extractSongFromHtml(html);
      expect(performance.now() - t).toBeLessThan(1_000);
    });
  }
  it("continua lendo metadados, título e a cifra de uma página normal", () => {
    const page = `<html><head><title>Grande é o Senhor - Banda - Cifras</title><meta property="og:title" content="Grande é o Senhor - Banda"></head>
      <body><h1>Grande é o Senhor</h1><script>var x = "<pre>nada</pre>";</script><p>Tom: <b>G</b></p><pre>G       D
Grande é o Senhor
Em      C
e mui digno de louvor</pre></body></html>`;
    const song = extractSongFromHtml(page);
    expect(song.title).toBe("Grande é o Senhor");
    expect(song.artist).toBe("Banda");
    expect(song.key).toBe("G");
    expect(song.chordpro).toMatch(/\[G\]Grande é.*\[D\]/);
    expect(song.chordpro).toContain("[Em]e mui");
  });
  it("elementsOf e removeElements tratam tags sem fechamento sem travar", () => {
    expect(elementsOf("<pre>a</pre><pre>b", "pre").map((e) => e.body)).toEqual(["a"]);
    expect(removeElements("antes<script>x</script>meio<script>sem fim", ["script"])).toBe("antes meio");
  });
});
