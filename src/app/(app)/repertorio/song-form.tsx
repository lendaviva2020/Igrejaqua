"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { AlertTriangle, Link2 } from "lucide-react";
import { ChordSheet } from "@/components/music/chord-sheet";
import { FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { ChordProError, parseChordPro, validateChordPro, type ChordProIssue } from "@/lib/chords/chordpro";
import { createSongAction } from "@/modules/repertoire/actions";
import { CreateSongSchema, MUSICAL_KEYS, SONG_ORIGINS, SONG_ORIGIN_LABEL, TIME_SIGNATURES } from "@/modules/repertoire/schemas";
import { ChordAiPanel } from "./chord-ai-panel";
import { SongFinder, type FinderFill } from "./song-finder";

type FormValues = z.input<typeof CreateSongSchema>;

const ISSUE_TEXT: Readonly<Record<ChordProIssue["code"], (i: ChordProIssue) => string>> = {
  unknown_chord: (i) => `Linha ${i.line}: "${i.text}" não parece um acorde (fica como está; confira).`,
  unknown_directive: (i) => `Linha ${i.line}: diretiva {${i.text}} não é reconhecida e não aparece na cifra.`,
  unclosed_section: (i) => `Linha ${i.line}: a seção "${i.text}" não foi fechada com {end_of_${i.text}}.`,
  no_chords: () => "Ainda não há acordes. Você pode salvar só a letra, mas o Palco fica sem cifra.",
};

/**
 * Nova música: buscador (link, nome, colagem) → REVISÃO (este formulário) → confirmação explícita.
 * Nada é salvo sem "Confirmar e salvar" e a declaração de direito de uso.
 */
export function SongForm({ aiReady }: { aiReady: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<{ label: string; url: string | null } | null>(null);
  const { register, handleSubmit, reset, getValues, setValue, control, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(CreateSongSchema),
    defaultValues: { title: "", artist: "", album: "", originalKey: "G", chordpro: "", referenceUrl: "", origin: "user_provided", sourceType: "manual", timeSignature: "4/4" },
  });
  const chordpro = useWatch({ control, name: "chordpro" }) ?? "";

  // Prévia e validação ao vivo, sem alterar o texto digitado.
  const preview = useMemo(() => {
    if (chordpro.trim() === "") return { song: null, issues: [] as readonly ChordProIssue[], error: null as string | null };
    try {
      return { song: parseChordPro(chordpro), issues: validateChordPro(chordpro), error: null };
    } catch (e) {
      return { song: null, issues: [], error: e instanceof ChordProError ? e.message : "Cifra inválida." };
    }
  }, [chordpro]);

  /** O que veio do buscador preenche o formulário; o que não veio mantém o valor atual. */
  const applyFill = (fill: FinderFill): void => {
    const current = getValues();
    reset({
      ...current,
      title: fill.title ?? current.title,
      artist: fill.artist ?? current.artist ?? "",
      album: fill.album ?? current.album ?? "",
      originalKey: fill.key !== null && (MUSICAL_KEYS as readonly string[]).includes(fill.key) ? (fill.key as FormValues["originalKey"]) : current.originalKey,
      chordpro: fill.chordpro !== "" ? fill.chordpro : current.chordpro,
      referenceUrl: fill.referenceUrl ?? current.referenceUrl ?? "",
      sourceType: fill.sourceType,
      sourceUrl: fill.sourceUrl ?? "",
      rightsConfirmed: current.rightsConfirmed,
      ...(fill.bpm !== null ? { bpm: fill.bpm } : {}),
    });
    setSource({ label: fill.sourceLabel, url: fill.sourceUrl });
  };

  const onSubmit = handleSubmit((values) => {
    setError(null);
    start(async () => {
      const r = await createSongAction(values);
      if (r.ok) { reset(); setSource(null); router.push(`/repertorio/${r.data.songId}`); } else setError(r.error.message);
    });
  });

  return (
    <>
      <SongFinder onFill={applyFill} getTerms={() => ({ title: getValues("title") ?? "", artist: getValues("artist") ?? "" })} />
      {aiReady ? (
        <ChordAiPanel
          applyLabel="Usar esta cifra no formulário"
          getSong={() => ({ title: getValues("title") ?? "", artist: getValues("artist") ?? "", key: getValues("originalKey") ?? "" })}
          onApply={(draft) => {
            setValue("chordpro", draft.chordpro, { shouldDirty: true, shouldValidate: true });
            setValue("sourceType", "ai");
            if (draft.key !== null && (MUSICAL_KEYS as readonly string[]).includes(draft.key)) setValue("originalKey", draft.key as FormValues["originalKey"], { shouldDirty: true });
            setSource({ label: "Cifra com IA (revisada pela equipe)", url: null });
            return null;
          }}
        />
      ) : null}

      <form onSubmit={onSubmit} className="flex max-w-5xl flex-col gap-6" noValidate aria-labelledby="revisar-titulo">
        <h3 id="revisar-titulo" className="font-sans text-base font-semibold">Revisar e salvar</h3>
        {source !== null ? (
          <p className="flex flex-wrap items-center gap-2 text-sm text-texto-2"><Link2 aria-hidden="true" size={16} className="text-ambar" />Fonte: <span className="font-semibold text-texto">{source.label}</span>{source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer" className="truncate text-ambar-claro underline">{new URL(source.url).hostname.replace(/^www\./, "")}<span className="sr-only"> (abre em nova aba)</span></a> : null}</p>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <FormField label="Título" error={errors.title?.message} {...register("title")} />
            <FormField label="Autor/Intérprete (opcional)" error={errors.artist?.message} {...register("artist")} />
            <FormField label="Álbum (opcional)" error={errors.album?.message} {...register("album")} />
            <div className="grid grid-cols-3 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="originalKey" className="text-sm font-medium">Tom original</label>
                <select id="originalKey" className="min-h-11 rounded-controle border border-borda bg-fundo px-3" {...register("originalKey")}>
                  {MUSICAL_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="timeSignature" className="text-sm font-medium">Compasso</label>
                <select id="timeSignature" className="min-h-11 rounded-controle border border-borda bg-fundo px-3" {...register("timeSignature")}>
                  {TIME_SIGNATURES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <FormField label="BPM" type="number" inputMode="numeric" error={errors.bpm?.message} {...register("bpm")} />
            </div>
            <FormField label="Link para ouvir (opcional)" type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://www.youtube.com/watch?v=…" hint="Vídeo ou áudio (YouTube, Spotify…) para a equipe ensaiar." error={errors.referenceUrl?.message} {...register("referenceUrl")} />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="chordpro" className="text-sm font-medium">Cifra (ChordPro)</label>
              <textarea id="chordpro" rows={14} spellCheck={false} aria-describedby="chordpro-hint" className="rounded-controle border border-borda bg-fundo p-3 font-mono text-sm" {...register("chordpro")} />
              <p id="chordpro-hint" className="text-xs text-texto-2">Acordes entre colchetes antes da sílaba, no tom original: [G]Grande é o [D]Senhor. Seções: [Verso], [Refrão], [Ponte] numa linha sozinha.</p>
              {errors.chordpro?.message ? <p role="alert" className="text-sm text-perigo">{errors.chordpro.message}</p> : null}
            </div>
          </div>

          <section aria-labelledby="previa-titulo" className="flex min-w-0 flex-col gap-2">
            <h4 id="previa-titulo" className="font-sans text-sm font-semibold">Prévia</h4>
            {preview.error !== null ? <p role="alert" className="text-sm text-perigo">{preview.error}</p> : null}
            {preview.issues.length > 0 ? (
              <ul aria-label="Avisos da cifra" className="flex flex-col gap-1">
                {preview.issues.slice(0, 8).map((i, n) => <li key={`${i.code}-${i.line}-${n}`} className="flex gap-2 text-xs text-ambar-claro"><AlertTriangle aria-hidden="true" size={14} className="mt-0.5 shrink-0" />{ISSUE_TEXT[i.code](i)}</li>)}
              </ul>
            ) : null}
            <div className="max-h-[32rem] min-h-40 overflow-auto rounded-controle border border-linha bg-fundo p-4">
              {preview.song !== null ? <ChordSheet song={preview.song} tone="paper" /> : <p className="text-sm text-texto-2">A cifra aparece aqui enquanto você revisa.</p>}
            </div>
          </section>
        </div>

        <fieldset className="flex max-w-2xl flex-col gap-3 rounded-superficie border border-linha bg-superficie p-4">
          <legend className="px-1 text-sm font-semibold">Direitos de uso</legend>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="origin" className="text-sm font-medium">De onde vem esta cifra?</label>
            <select id="origin" className="min-h-11 rounded-controle border border-borda bg-fundo px-3" {...register("origin")}>
              {SONG_ORIGINS.map((o) => <option key={o} value={o}>{SONG_ORIGIN_LABEL[o]}</option>)}
            </select>
          </div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-ambar" aria-describedby="direitos-ajuda" {...register("rightsConfirmed")} />
            <span><span className="font-medium">Confirmo que a igreja tem direito de usar esta letra e cifra</span> (licença como a CCLI, autorização do autor, conteúdo próprio ou de domínio público).</span>
          </label>
          <p id="direitos-ajuda" className="text-xs text-texto-2">A música fica só no repertório da sua igreja. O IGREJAQUA não publica nem compartilha cifras de terceiros.</p>
          {errors.rightsConfirmed?.message ? <p role="alert" className="text-sm text-perigo">{errors.rightsConfirmed.message}</p> : null}
        </fieldset>

        {error ? <p role="alert" className="text-sm text-perigo">{error}</p> : null}
        <div><Button type="submit" disabled={pending}>{pending ? "Salvando…" : "Confirmar e salvar"}</Button></div>
      </form>
    </>
  );
}
