import type { Metadata } from "next";
import Link from "next/link";
import { LibraryBig, Plus, Search } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { buttonClasses } from "@/components/ui/button";
import { resolveChurchContext } from "@/lib/auth/context";
import { can } from "@/lib/permissions/capabilities";
import { artistOptions, filterSongs, type LibraryFilters } from "@/modules/repertoire/library-filter";
import { listCollections, listMyFavoriteSongIds, listSongsForLibrary } from "@/modules/repertoire/queries";
import { MUSICAL_KEYS } from "@/modules/repertoire/schemas";
import { getAiState } from "@/modules/settings/queries";
import { CollectionForm } from "./collection-form";
import { FavoriteButton } from "./favorite-button";
import { SongForm } from "./song-form";

export const metadata: Metadata = { title: "Repertório" };

type Params = { q?: string; tom?: string; artista?: string; colecao?: string; fav?: string };
const one = (v: string | undefined, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

export default async function RepertoirePage({ searchParams }: { searchParams: Promise<Params> }) {
  const ctx = await resolveChurchContext();
  const sp = await searchParams;
  const manage = can(ctx, "repertoire.manage");
  const [songs, favorites, collections, ai] = await Promise.all([listSongsForLibrary(ctx.churchId), listMyFavoriteSongIds(ctx.churchId), listCollections(ctx.churchId), manage ? getAiState(ctx.churchId) : Promise.resolve(null)]);

  const filters: LibraryFilters = {
    q: one(sp.q, 120),
    key: (MUSICAL_KEYS as readonly string[]).includes(one(sp.tom, 4)) ? one(sp.tom, 4) : null,
    artist: one(sp.artista, 200) || null,
    collectionId: collections.some((c) => c.id === sp.colecao) ? (sp.colecao ?? null) : null,
    favoritesOnly: sp.fav === "1",
  };
  const collection = collections.find((c) => c.id === filters.collectionId) ?? null;
  const shown = filterSongs(songs, filters, { favorites, collectionSongIds: collection === null ? null : new Set(collection.songIds) });
  const filtering = filters.q !== "" || filters.key !== null || filters.artist !== null || collection !== null || filters.favoritesOnly;
  const recent = filtering ? [] : [...songs].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 4);
  const field = "min-h-11 rounded-controle border border-borda bg-fundo px-3 text-base";

  return (
    <>
      <PageHeader title="Repertório" description="Músicas e cifras da igreja: procure, transponha e abra no Palco."
        actions={<div className="flex flex-wrap gap-2">
          <Link href="/repertorio/biblioteca" className={buttonClasses("secondary")}><LibraryBig aria-hidden="true" size={16} className="text-ambar" />Biblioteca aberta</Link>
          {manage ? <a href="#nova" className={buttonClasses("primary")}><Plus aria-hidden="true" size={16} />Adicionar música</a> : null}
        </div>} />

      <form method="get" role="search" aria-label="Filtrar o repertório" className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] lg:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]">
        <label className="sr-only" htmlFor="q">Buscar música</label>
        <input id="q" name="q" type="search" defaultValue={filters.q} placeholder="Música, artista, álbum ou tema" className={field} />
        <label className="sr-only" htmlFor="tom">Tom</label>
        <select id="tom" name="tom" defaultValue={filters.key ?? ""} className={field}><option value="">Todos os tons</option>{MUSICAL_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
        <label className="sr-only" htmlFor="artista">Artista</label>
        <select id="artista" name="artista" defaultValue={filters.artist ?? ""} className={field}><option value="">Todos os artistas</option>{artistOptions(songs).map((a) => <option key={a} value={a}>{a}</option>)}</select>
        {collections.length > 0 ? <><label className="sr-only" htmlFor="colecao">Coleção</label><select id="colecao" name="colecao" defaultValue={filters.collectionId ?? ""} className={field}><option value="">Todas as coleções</option>{collections.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.songIds.length})</option>)}</select></> : null}
        <div className="flex items-center gap-3">
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="fav" value="1" defaultChecked={filters.favoritesOnly} className="size-5 accent-ambar" />Favoritas</label>
          <button type="submit" className={buttonClasses("secondary")}><Search aria-hidden="true" size={16} />Filtrar</button>
        </div>
      </form>
      {filtering ? <p className="mb-4 text-sm text-texto-2" aria-live="polite">{shown.length} {shown.length === 1 ? "música encontrada" : "músicas encontradas"} · <Link href="/repertorio" className="text-ambar-claro underline">limpar filtros</Link></p> : null}

      {recent.length > 0 ? (
        <section aria-labelledby="recentes" className="mb-6">
          <h2 id="recentes" className="mb-2 text-lg">Adicionadas recentemente</h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{recent.map((s) => (
            <li key={s.id}><Link href={`/repertorio/${s.id}`} className="flex h-full flex-col rounded-superficie border border-linha bg-superficie p-3 hover:border-ambar/60"><span className="font-semibold leading-tight">{s.title}</span><span className="text-sm text-texto-2">{s.artist ?? "Sem artista"}{s.default_key ? ` · ${s.default_key}` : ""}</span></Link></li>
          ))}</ul>
        </section>
      ) : null}

      {songs.length === 0 ? (
        <EmptyState title="Repertório vazio">{manage ? "Adicione a primeira música abaixo: por link, pelo nome ou colando a cifra." : "A liderança ainda não cadastrou músicas."}</EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState title="Nenhuma música com esses filtros"><Link href="/repertorio" className="text-ambar-claro underline">Ver todas</Link></EmptyState>
      ) : (
        <section aria-labelledby="todas">
          <h2 id="todas" className="sr-only">Músicas</h2>
          <ul className="divide-y divide-linha rounded-superficie border border-linha bg-superficie px-2 sm:px-4">
            {shown.map((s) => (
              <li key={s.id} className="flex items-center gap-1">
                <Link href={`/repertorio/${s.id}`} className="flex min-h-12 min-w-0 flex-1 items-baseline justify-between gap-4 py-3 hover:text-ambar-claro">
                  <span className="min-w-0"><span className="font-medium">{s.title}</span>{s.artist ? <span className="text-sm text-texto-2"> — {s.artist}</span> : null}</span>
                  {s.default_key ? <span className="tabular shrink-0 font-mono text-sm text-ambar-claro">{s.default_key}</span> : null}
                </Link>
                <FavoriteButton songId={s.id} title={s.title} favorite={favorites.has(s.id)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {manage ? (
        <>
          <section aria-labelledby="colecoes" className="mt-8 max-w-2xl"><h2 id="colecoes" className="mb-2 text-lg">Coleções</h2><p className="mb-3 text-sm text-texto-2">Agrupe músicas por ocasião (Ceia, Natal, Abertura…). As músicas entram pela página de cada uma.</p><CollectionForm /></section>
          <section id="nova" aria-labelledby="nova-titulo" className="mt-10 scroll-mt-20"><h2 id="nova-titulo" className="mb-3 text-2xl">Adicionar música</h2><SongForm aiReady={ai !== null && ai.enabled && ai.configured} /></section>
        </>
      ) : null}
    </>
  );
}
