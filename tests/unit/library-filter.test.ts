import { describe, expect, it } from "vitest";
import { artistOptions, filterSongs, type LibraryFilters } from "@/modules/repertoire/library-filter";

const SONGS = [
  { id: "1", title: "Grande é o Senhor", artist: "Adhemar de Campos", default_key: "G", album: null, tags: ["louvor"] },
  { id: "2", title: "Ressuscita-me", artist: "Aline Barros", default_key: "D", album: "Ao Vivo", tags: ["adoração"] },
  { id: "3", title: "Lugar Secreto", artist: "aline barros", default_key: "G", album: null, tags: [] },
];
const NONE: LibraryFilters = { q: "", key: null, artist: null, collectionId: null, favoritesOnly: false };
const ctx = { favorites: new Set<string>(), collectionSongIds: null };

describe("filtros da biblioteca", () => {
  it("busca sem acento em título, artista, álbum e tags", () => {
    expect(filterSongs(SONGS, { ...NONE, q: "grande senhor" }, ctx).map((s) => s.id)).toEqual(["1"]);
    expect(filterSongs(SONGS, { ...NONE, q: "ao vivo" }, ctx).map((s) => s.id)).toEqual(["2"]);
    expect(filterSongs(SONGS, { ...NONE, q: "adoracao" }, ctx).map((s) => s.id)).toEqual(["2"]);
  });
  it("tom, artista (sem diferenciar caixa), favoritas e coleção", () => {
    expect(filterSongs(SONGS, { ...NONE, key: "G" }, ctx).map((s) => s.id)).toEqual(["1", "3"]);
    expect(filterSongs(SONGS, { ...NONE, artist: "Aline Barros" }, ctx).map((s) => s.id)).toEqual(["2", "3"]);
    expect(filterSongs(SONGS, { ...NONE, favoritesOnly: true }, { favorites: new Set(["3"]), collectionSongIds: null }).map((s) => s.id)).toEqual(["3"]);
    expect(filterSongs(SONGS, NONE, { favorites: new Set(), collectionSongIds: new Set(["1", "2"]) }).map((s) => s.id)).toEqual(["1", "2"]);
  });
  it("lista de artistas sem duplicar por caixa/acento", () => {
    expect(artistOptions(SONGS)).toEqual(["Adhemar de Campos", "Aline Barros"]);
  });
});
