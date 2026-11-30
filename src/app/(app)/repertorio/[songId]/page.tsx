import type { Metadata } from "next";
import Link from "next/link";
import { PlayCircle } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChordSheet } from "@/components/music/chord-sheet";
import { PageHeader } from "@/components/shared/page-header";
import { resolveChurchContext } from "@/lib/auth/context";
import { parseChordPro, transposeSong } from "@/lib/chords/chordpro";
import { semitonesBetween, transposeKey } from "@/lib/music-theory";
import { getDefaultVersionBySong, getSongProvenance, listCollections, listMyFavoriteSongIds } from "@/modules/repertoire/queries";
import { KeySelect } from "@/components/music/key-select";
import { FavoriteButton } from "../favorite-button";
import { CollectionToggles } from "./collection-toggles";
import { KEY_PATTERN } from "@/modules/repertoire/schemas";
import { can } from "@/lib/permissions/capabilities";
import { getAiState } from "@/modules/settings/queries";
import { ChordAiRefresh } from "./chord-ai-refresh";

export const metadata: Metadata = { title: "Música" };

const ORIGIN_TEXT: Readonly<Record<string, string>> = {
  user_provided: "Cifra fornecida pela igreja, que declarou ter direito de uso. Uso restrito a esta igreja.",
  licensed: "Cifra licenciada (ex.: CCLI), conforme declarado pela igreja. Uso restrito a esta igreja.",
  authorized: "Cifra autorizada pelo titular, conforme declarado pela igreja. Uso restrito a esta igreja.",
  own: "Música própria da igreja.",
  public_domain: "Domínio público ou licença livre (Biblioteca aberta).",
};
const SOURCE_NAME: Readonly<Record<string, string>> = { youtube: "YouTube", spotify: "Spotify", cifraclub: "Cifra Club", letras: "Letras.mus.br", generic: "página da web", manual: "colada pela igreja", library: "Biblioteca aberta", ai: "Cifra com IA" };

/** Link de referência salvo com a música. Só https é exibido (o banco já recusa outros esquemas). */
function referenceLink(raw: string | null): { href: string; label: string; host: string } | null {
  if (raw === null || !raw.startsWith("https://")) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^(www|m|music)\./, "");
    const platform = host === "youtube.com" || host === "youtu.be" ? "YouTube" : host === "open.spotify.com" || host === "spotify.com" ? "Spotify" : null;
    return { href: url.toString(), label: platform !== null ? `Ouvir no ${platform}` : "Ouvir referência", host: platform !== null ? "" : host };
  } catch {
    return null;
  }
}

export default async function SongPage({ params, searchParams }: { params: Promise<{ songId: string }>; searchParams: Promise<{ tom?: string }> }) {
  const { songId } = await params;
  if (!z.string().uuid().safeParse(songId).success) notFound();
  const { tom } = await searchParams;
  const ctx = await resolveChurchContext();
  const [version, ai, provenance, favorites, collections] = await Promise.all([
    getDefaultVersionBySong(ctx.churchId, songId), getAiState(ctx.churchId), getSongProvenance(ctx.churchId, songId), listMyFavoriteSongIds(ctx.churchId), listCollections(ctx.churchId),
  ]);
  if (version === null) notFound();

  const target = tom !== undefined && KEY_PATTERN.test(tom) ? tom : version.original_key;
  const song = transposeSong(parseChordPro(version.chordpro), version.original_key, target);
  const shift = semitonesBetween(version.original_key, target);
  const up = transposeKey(target, 1);
  const down = transposeKey(target, -1);

  const reference = referenceLink(version.songs.reference_url);
  return (
    <>
      <PageHeader
        title={version.songs.title}
        description={[version.songs.artist, provenance.album, `Tom original ${version.original_key}`, provenance.timeSignature, version.bpm ? `${version.bpm} BPM` : null].filter(Boolean).join(" · ")}
        actions={<div className="flex items-center gap-1"><FavoriteButton songId={songId} title={version.songs.title} favorite={favorites.has(songId)} /><Link className="inline-flex min-h-11 items-center rounded-controle bg-palco px-4 text-sm text-palco-txt" href={`/palco/${version.id}?tom=${encodeURIComponent(target)}`}>Abrir no Palco</Link></div>}
      />
      {reference !== null ? (
        <a href={reference.href} target="_blank" rel="noopener noreferrer" className="mb-6 inline-flex min-h-11 items-center gap-2 rounded-full border border-borda px-4 text-sm font-semibold text-texto hover:border-ambar">
          <PlayCircle aria-hidden="true" size={18} className="text-ambar" />{reference.label}<span className="text-texto-2">{reference.host}</span><span className="sr-only"> (abre em nova aba)</span>
        </a>
      ) : null}
      <nav aria-label="Transposição" className="mb-6 flex items-center gap-3 text-sm">
        <Link className="inline-flex min-h-11 items-center border border-borda px-3" href={`?tom=${encodeURIComponent(down)}`} aria-label={`Descer meio tom para ${down}`}>−½</Link>
        <p aria-live="polite">Tom <strong className="font-mono">{target}</strong>{shift !== 0 ? ` (${shift > 0 ? "+" : ""}${shift})` : ""}</p>
        <Link className="inline-flex min-h-11 items-center border border-borda px-3" href={`?tom=${encodeURIComponent(up)}`} aria-label={`Subir meio tom para ${up}`}>+½</Link>
        {target !== version.original_key ? <Link className="text-ambar-claro underline" href="?">Voltar ao original</Link> : null}
        <KeySelect originalKey={version.original_key} current={target} label="Escolher tom" />
      </nav>
      {ai.enabled && ai.configured && can(ctx, "repertoire.manage") ? (
        <ChordAiRefresh versionId={version.id} title={version.songs.title} artist={version.songs.artist ?? ""} songKey={version.original_key} emptyChords={!/\[[^\]]+\]/.test(version.chordpro)} />
      ) : null}
      <ChordSheet song={song} tone="paper" />
      {can(ctx, "repertoire.manage") && collections.length > 0 ? <div className="mt-8"><CollectionToggles songId={songId} collections={collections.map((c) => ({ id: c.id, name: c.name, inCollection: c.songIds.includes(songId) }))} /></div> : null}
      <section aria-labelledby="origem" className="mt-8 max-w-2xl text-xs text-texto-2">
        <h2 id="origem" className="mb-1 font-sans text-xs font-semibold text-texto">Origem e direitos</h2>
        {provenance.origin !== null ? <p>{ORIGIN_TEXT[provenance.origin] ?? "Origem não informada."}</p> : null}
        {provenance.sources.filter((src) => src.source_url !== null).map((src, i) => (
          <p key={i}>Fonte: <a className="underline" href={src.source_url ?? undefined} target="_blank" rel="noopener noreferrer">{SOURCE_NAME[src.source_type] ?? "página da web"}<span className="sr-only"> (abre em nova aba)</span></a>{src.attribution ? ` (${src.attribution})` : ""}</p>
        ))}
        {version.songs.copyright_notice ? <p className="mt-1">{version.songs.copyright_notice}</p> : null}
      </section>
    </>
  );
}
