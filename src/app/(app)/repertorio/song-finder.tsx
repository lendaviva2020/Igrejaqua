"use client";

import Link from "next/link";
import { useId, useMemo, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ClipboardPaste, ExternalLink, Info, Link2, Search, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import { findSongByLinkAction, searchSongsAction, type FinderResult, type SearchResults } from "@/modules/repertoire/finder-actions";
import { extractSongFromPaste, type ImportWarning } from "@/modules/repertoire/import/extract";
import { chordSearchUrl } from "@/modules/repertoire/import/search";
import { DETECT_ERROR_TEXT, detectSource, type SongSourceType } from "@/modules/repertoire/sources/detect";
import { AddLibrarySong } from "./biblioteca/add-library-song";

/** O que o buscador entrega ao formulário de revisão. Nada é salvo aqui. */
export interface FinderFill {
  readonly title: string | null;
  readonly artist: string | null;
  readonly album: string | null;
  readonly key: string | null;
  readonly bpm: number | null;
  readonly chordpro: string;
  readonly referenceUrl: string | null;
  readonly sourceType: Exclude<SongSourceType, "library">;
  readonly sourceUrl: string | null;
  readonly sourceLabel: string;
}

const WARNING_TEXT: Readonly<Record<ImportWarning, string>> = {
  "key-estimated": "O tom não estava indicado: estimamos pelo primeiro acorde. Confira.",
  "key-missing": "Não encontramos o tom. Escolha o tom original no formulário.",
  "no-chords": "Não reconhecemos acordes no texto. Confira se copiou a cifra (acordes em cima da letra).",
  "tabs-removed": "As tablaturas ficaram de fora (o repertório guarda acordes e letra).",
  capo: "Há indicação de capotraste; ela foi incluída no início da cifra.",
  "artist-missing": "Não encontramos o artista. Preencha no formulário.",
  "media-no-chords": "YouTube e Spotify não trazem cifra, só o áudio: vieram música e artista, e o link fica salvo para a equipe ouvir.",
};

type Mode = "link" | "search" | "paste";

function StatusLine({ tone, icon: Icon, children }: { tone: "ok" | "warn" | "info"; icon: typeof Info; children: ReactNode }) {
  return <p className={cn("flex items-start gap-2 text-sm font-semibold", tone === "ok" ? "text-sucesso" : tone === "warn" ? "text-ambar-claro" : "text-texto")}><Icon aria-hidden="true" size={18} className="mt-0.5 shrink-0" />{children}</p>;
}

/**
 * Smart Song Finder — três caminhos para trazer uma música, sempre para REVISÃO antes de salvar:
 *  1. Link (YouTube, Spotify, Cifra Club, Letras ou outra página): identifica a fonte enquanto a pessoa digita;
 *  2. Nome: procura no repertório da igreja e na Biblioteca aberta (domínio público, pronta para usar);
 *  3. Colar cifra: conversão local, funciona com qualquer site.
 */
export function SongFinder({ onFill, getTerms }: { onFill: (fill: FinderFill) => void; getTerms: () => { title: string; artist: string } }) {
  const id = useId();
  const [mode, setMode] = useState<Mode>("link");
  const [url, setUrl] = useState("");
  const [query, setQuery] = useState("");
  const [pasted, setPasted] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<FinderResult | null>(null);
  const [search, setSearch] = useState<SearchResults | null>(null);
  const [pasteDone, setPasteDone] = useState<readonly ImportWarning[] | null>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const detected = useMemo(() => (url.trim().length >= 8 ? detectSource(url) : null), [url]);

  const choose = (next: Mode): void => {
    setMode(next);
    setError(null);
    if (next === "paste") requestAnimationFrame(() => pasteRef.current?.focus());
  };

  const fillFrom = (r: FinderResult): void => {
    onFill({
      title: r.identity.title, artist: r.identity.artist, album: r.identity.album, key: r.identity.key, bpm: r.identity.bpm,
      chordpro: r.chordpro, referenceUrl: r.referenceUrl,
      sourceType: r.source?.type === "library" || r.source === null ? "manual" : r.source.type, sourceUrl: r.source?.url ?? null, sourceLabel: r.source?.label ?? "Colada pela igreja",
    });
  };

  const submitLink = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setError(null);
    setPasteDone(null);
    if (detected !== null && !detected.ok) { setError(DETECT_ERROR_TEXT[detected.reason]); return; }
    start(async () => {
      const r = await findSongByLinkAction({ url });
      if (!r.ok) {
        setFound(null);
        setError(r.error.message);
        if (r.error.fields?.["fallback"]?.includes("paste") === true) choose("paste");
        return;
      }
      setFound(r.data);
      fillFrom(r.data);
    });
  };

  const submitSearch = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await searchSongsAction({ query });
      if (r.ok) setSearch(r.data); else { setSearch(null); setError(r.error.message); }
    });
  };

  /** Colagem: converte no navegador e mantém a identificação/fonte de um link anterior. */
  const convert = (text: string): void => {
    setError(null);
    if (text.trim() === "") { setError("Cole a cifra no campo antes de converter."); return; }
    const song = extractSongFromPaste(text);
    setPasteDone(song.warnings);
    onFill({
      title: song.title ?? found?.identity.title ?? null, artist: song.artist ?? found?.identity.artist ?? null, album: found?.identity.album ?? null,
      key: song.key, bpm: song.bpm, chordpro: song.chordpro, referenceUrl: found?.referenceUrl ?? null,
      // A cifra foi colada pela igreja; o link (Cifra Club etc.) fica registrado como fonte/atribuição.
      sourceType: found?.source !== undefined && found.source !== null && found.source.type !== "library" ? found.source.type : "manual",
      sourceUrl: found?.source?.url ?? null, sourceLabel: found?.source?.label ?? "Colada pela igreja",
    });
  };

  const pasteFromClipboard = async (): Promise<void> => {
    setError(null);
    if (typeof navigator === "undefined" || navigator.clipboard?.readText === undefined) { setError("Este navegador não permite ler a área de transferência. Toque e segure no campo e escolha Colar."); return; }
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim() === "") { setError("A área de transferência está vazia. Copie a cifra e tente de novo."); return; }
      setPasted(text);
      convert(text);
    } catch {
      setError("O navegador não deu permissão para ler a área de transferência. Toque e segure no campo e escolha Colar.");
    }
  };

  const webSearchHref = (): string | null => {
    const fromForm = getTerms();
    const title = fromForm.title.trim() || found?.identity.title || query.trim();
    if (title === "") return null;
    return chordSearchUrl(title, fromForm.artist.trim() || found?.identity.artist || "");
  };

  /** Lê título/artista do formulário NO CLIQUE (podem ter sido editados depois da busca). */
  const openWebSearch = (): void => {
    const href = webSearchHref();
    if (href === null) { setError("Preencha o título para procurar a cifra."); return; }
    window.open(href, "_blank", "noopener,noreferrer");
  };

  const tab = (value: Mode, label: string, Icon: typeof Link2) => (
    <button type="button" onClick={() => choose(value)} aria-pressed={mode === value}
      className={cn("inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors sm:flex-none sm:px-4", mode === value ? "bg-ambar text-sobre-ambar" : "text-texto-2 hover:text-texto")}>
      <Icon aria-hidden="true" size={16} />{label}
    </button>
  );

  const webHref = webSearchHref();
  return (
    <section aria-labelledby={`${id}-titulo`} className="mb-8 max-w-2xl rounded-superficie border border-linha bg-superficie p-4 sm:p-5">
      <h3 id={`${id}-titulo`} className="font-sans text-base font-semibold">Encontrar música</h3>
      <p className="mt-0.5 text-sm text-texto-2">Traga a música por link, pelo nome ou colando a cifra. Você revisa tudo antes de salvar.</p>

      <div role="group" aria-label="Como encontrar" className="mt-4 flex gap-1 rounded-full border border-linha bg-fundo p-1 sm:inline-flex">
        {tab("link", "Link", Link2)}
        {tab("search", "Nome", Search)}
        {tab("paste", "Colar cifra", ClipboardPaste)}
      </div>

      {mode === "link" ? (
        <form onSubmit={submitLink} className="mt-3 flex flex-col gap-2" noValidate>
          <label htmlFor={`${id}-url`} className="sr-only">Link da música</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id={`${id}-url`} type="url" inputMode="url" autoComplete="off" spellCheck={false}
              placeholder="YouTube, Spotify, Cifra Club ou página da cifra"
              value={url} onChange={(e) => { setUrl(e.target.value); setFound(null); }}
              aria-invalid={error !== null ? true : undefined} aria-describedby={`${id}-fonte`}
              className="min-h-11 min-w-0 flex-1 rounded-controle border border-borda bg-fundo px-3 text-base text-texto placeholder:text-texto-2/70" />
            <Button type="submit" disabled={pending || url.trim() === "" || (detected !== null && !detected.ok)} aria-busy={pending}>
              {pending ? (detected?.ok === true && detected.retrieval === "page" ? "Procurando cifra…" : "Identificando música…") : "Encontrar música"}
            </Button>
          </div>
          <p id={`${id}-fonte`} className="min-h-5 text-xs text-texto-2" aria-live="polite">
            {detected === null ? "Cole o link. O tipo de fonte aparece aqui." : !detected.ok ? DETECT_ERROR_TEXT[detected.reason]
              : detected.retrieval === "metadata" ? `${detected.label}: identificamos música e artista (vídeo e áudio não trazem cifra).`
              : detected.retrieval === "identify_only" ? `${detected.label}: identificamos a música pelo link. A cifra você copia da página e cola aqui.`
              : `Página de ${detected.host}: vamos tentar ler a cifra.`}
          </p>
        </form>
      ) : mode === "search" ? (
        <form onSubmit={submitSearch} className="mt-3 flex flex-col gap-2 sm:flex-row" noValidate role="search">
          <label htmlFor={`${id}-q`} className="sr-only">Nome da música ou artista</label>
          <input id={`${id}-q`} type="search" autoComplete="off" placeholder="Nome da música ou do artista" value={query} onChange={(e) => setQuery(e.target.value)}
            className="min-h-11 min-w-0 flex-1 rounded-controle border border-borda bg-fundo px-3 text-base text-texto placeholder:text-texto-2/70" />
          <Button type="submit" disabled={pending || query.trim().length < 2} aria-busy={pending}>{pending ? "Procurando…" : "Pesquisar"}</Button>
        </form>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          <label htmlFor={`${id}-cifra`} className="sr-only">Cifra copiada</label>
          <textarea ref={pasteRef} id={`${id}-cifra`} rows={7} spellCheck={false} value={pasted} onChange={(e) => setPasted(e.target.value)}
            placeholder={"Cole aqui a cifra com os acordes em cima da letra (ou em ChordPro).\nTítulo, artista e tom no começo também são aproveitados."}
            className="rounded-controle border border-borda bg-fundo p-3 font-mono text-sm text-texto placeholder:font-sans placeholder:text-texto-2/70" />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void pasteFromClipboard()}><ClipboardPaste aria-hidden="true" size={16} />Colar e converter</Button>
            <Button type="button" variant="secondary" disabled={pasted.trim() === ""} onClick={() => convert(pasted)}>Converter cifra</Button>
            <Button type="button" variant="secondary" onClick={openWebSearch}><Search aria-hidden="true" size={16} />Procurar a cifra na web<span className="sr-only"> (abre em nova aba)</span></Button>
          </div>
        </div>
      )}

      <div aria-live="polite">
        {error !== null ? <p role="alert" className="mt-3 text-sm text-perigo">{error}</p> : null}

        {mode !== "search" && found !== null ? (
          <div className="mt-4 flex flex-col gap-3 border-t border-linha pt-4">
            {found.status === "chords_found" ? <StatusLine tone="ok" icon={CheckCircle2}>Cifra encontrada em {found.source?.host}. Confira no formulário abaixo.</StatusLine>
              : found.status === "identified" ? <StatusLine tone="ok" icon={CheckCircle2}>Música identificada pelo {found.source?.label}.</StatusLine>
              : found.status === "not_authorized" ? <StatusLine tone="warn" icon={ShieldAlert}>{found.identity.title !== null ? `Música identificada: ${found.identity.title}${found.identity.artist ? `, de ${found.identity.artist}` : ""}. ` : ""}O {found.source?.label} não oferece importação automática autorizada, então nada foi copiado de lá.</StatusLine>
              : found.status === "no_chords" ? <StatusLine tone="warn" icon={AlertTriangle}>A página abriu, mas não tem uma cifra reconhecível.</StatusLine>
              : <StatusLine tone="warn" icon={AlertTriangle}>Não conseguimos identificar a música por esse link.</StatusLine>}

            {found.duplicates.length > 0 ? (
              <div className="rounded-controle border border-ambar/60 bg-fundo p-3 text-sm">
                <p className="font-semibold">Já existe no repertório:</p>
                <ul className="mt-1 flex flex-col gap-1">{found.duplicates.map((d) => <li key={d.id}><Link href={`/repertorio/${d.id}`} className="text-ambar-claro underline">{d.title}{d.artist ? ` — ${d.artist}` : ""}</Link>{d.strength === "title" ? <span className="text-texto-2"> (mesmo título)</span> : null}</li>)}</ul>
              </div>
            ) : null}

            {found.libraryMatches.filter((m) => m.hasChords).length > 0 && found.status !== "chords_found" ? (
              <div className="rounded-controle border border-sucesso/50 bg-fundo p-3 text-sm">
                <p className="font-semibold">Encontrada na Biblioteca aberta, com cifra pronta e liberada para uso:</p>
                <ul className="mt-2 flex flex-col gap-2">{found.libraryMatches.filter((m) => m.hasChords).map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2"><span>{m.title}{m.artist ? ` — ${m.artist}` : ""} <span className="text-texto-2">({m.licenseLabel}, tom {m.key})</span></span><AddLibrarySong id={m.id} title={m.title} /></li>
                ))}</ul>
              </div>
            ) : null}

            {found.status !== "chords_found" ? (
              <ol aria-label="Como trazer a cifra" className="flex flex-col gap-2 text-sm">
                <li className="flex gap-2"><span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ambar text-xs font-bold text-sobre-ambar">1</span>
                  <span>{found.status === "not_authorized" && found.source !== null ? <a href={found.source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-ambar-claro underline">Abra a página da cifra<ExternalLink aria-hidden="true" size={14} /><span className="sr-only"> (abre em nova aba)</span></a> : webHref !== null ? <a href={webHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-ambar-claro underline">Procure a cifra na web<ExternalLink aria-hidden="true" size={14} /><span className="sr-only"> (abre em nova aba)</span></a> : "Abra a cifra num site de sua confiança"} e copie a cifra inteira.</span></li>
                <li className="flex gap-2"><span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ambar text-xs font-bold text-sobre-ambar">2</span>
                  <span>Volte e toque em <button type="button" className="font-semibold text-ambar-claro underline" onClick={() => { choose("paste"); void pasteFromClipboard(); }}>Colar e converter</button>. Título, artista e link já ficaram no formulário.</span></li>
              </ol>
            ) : null}
            {found.warnings.length > 0 ? <ul className="flex flex-col gap-1.5">{found.warnings.map((w) => <li key={w} className="flex gap-2 text-sm text-ambar-claro"><AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />{WARNING_TEXT[w]}</li>)}</ul> : null}
          </div>
        ) : null}

        {mode === "paste" && pasteDone !== null ? (
          <div className="mt-4 flex flex-col gap-2 border-t border-linha pt-4">
            <StatusLine tone="ok" icon={CheckCircle2}>Cifra convertida. Revise no formulário abaixo.</StatusLine>
            {pasteDone.map((w) => <p key={w} className="flex gap-2 text-sm text-ambar-claro"><AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />{WARNING_TEXT[w]}</p>)}
          </div>
        ) : null}

        {mode === "search" && search !== null ? (
          <div className="mt-4 flex flex-col gap-4 border-t border-linha pt-4">
            <section aria-label="No repertório da igreja">
              <h4 className="mb-1 font-sans text-sm font-semibold">No repertório da igreja</h4>
              {search.repertoire.length === 0 ? <p className="text-sm text-texto-2">Nenhuma música com esse nome.</p> : (
                <ul className="flex flex-col gap-1 text-sm">{search.repertoire.map((s) => <li key={s.id}><Link href={`/repertorio/${s.id}`} className="text-ambar-claro underline">{s.title}{s.artist ? ` — ${s.artist}` : ""}</Link>{s.key ? <span className="ml-2 font-mono text-texto-2">{s.key}</span> : null}</li>)}</ul>
              )}
            </section>
            <section aria-label="Na Biblioteca aberta">
              <h4 className="mb-1 font-sans text-sm font-semibold">Na Biblioteca aberta <span className="font-normal text-texto-2">(domínio público e licenças livres)</span></h4>
              {search.library.length === 0 ? <p className="text-sm text-texto-2">Nada encontrado.</p> : (
                <ul className="flex flex-col gap-2 text-sm">{search.library.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2"><span>{s.title}{s.artist ? ` — ${s.artist}` : ""} <span className="text-texto-2">({s.hasChords ? `cifra, tom ${s.key}` : "só letra"})</span></span><AddLibrarySong id={s.id} title={s.title} /></li>
                ))}</ul>
              )}
              {search.libraryTotal > search.library.length ? <Link href={`/repertorio/biblioteca?q=${encodeURIComponent(query)}`} className="mt-2 inline-block text-sm text-ambar-claro underline">Ver os {search.libraryTotal} resultados</Link> : null}
            </section>
            <p className="text-sm text-texto-2">Não achou? <a href={chordSearchUrl(query, "")} target="_blank" rel="noopener noreferrer" className="font-semibold text-ambar-claro underline">Procure a cifra na web<span className="sr-only"> (abre em nova aba)</span></a>, copie e use <button type="button" className="font-semibold text-ambar-claro underline" onClick={() => choose("paste")}>Colar cifra</button>.</p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
