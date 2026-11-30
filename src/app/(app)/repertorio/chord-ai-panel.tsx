"use client";

import { useMemo, useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { AiNote } from "@/components/ai/ai-note";
import { ChordSheet } from "@/components/music/chord-sheet";
import { Button } from "@/components/ui/button";
import { parseChordPro } from "@/lib/chords/chordpro";
import { draftChordsAction, type ChordDraft } from "@/modules/ai-assist/actions";

const CONFIDENCE_LABEL = { alta: "a IA conhece bem esta música", media: "confira com a gravação", baixa: "harmonia sugerida; a IA não conhece bem esta música" } as const;

export interface SongBasics { readonly title: string; readonly artist: string; readonly key: string }

/**
 * "Cifra com IA": a equipe cola a letra (opcional) e recebe um rascunho com acordes para revisar antes de usar.
 * Sem letra, vem só a harmonia por seção. A letra nunca é inventada pela IA (o servidor confere palavra por palavra).
 */
export function ChordAiPanel({ getSong, onApply, applyLabel, defaultOpen = false }: {
  getSong: () => SongBasics;
  onApply: (draft: ChordDraft) => Promise<string | null> | string | null;
  applyLabel: string;
  defaultOpen?: boolean;
}) {
  const [lyrics, setLyrics] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ChordDraft | null>(null);
  const preview = useMemo(() => {
    if (draft === null) return null;
    try { return parseChordPro(draft.chordpro); } catch { return null; }
  }, [draft]);

  const generate = (): void => {
    const song = getSong();
    setError(null);
    if (song.title.trim().length < 2) { setError("Preencha o título da música antes de gerar a cifra."); return; }
    start(async () => {
      const r = await draftChordsAction({
        title: song.title, ...(song.artist.trim() ? { artist: song.artist } : {}), ...(song.key ? { key: song.key } : {}),
        ...(lyrics.trim() ? { lyrics } : {}),
      });
      if (r.ok) setDraft(r.data); else setError(r.error.message);
    });
  };

  const apply = (): void => {
    if (draft === null) return;
    start(async () => {
      const problem = await onApply(draft);
      if (problem !== null) { setError(problem); return; }
      setDraft(null);
      setLyrics("");
    });
  };

  return (
    <details open={defaultOpen} className="mb-6 max-w-2xl rounded-superficie border border-ambar/40 bg-superficie">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-semibold marker:hidden">
        <Sparkles aria-hidden="true" size={18} className="text-ambar" />Cifra com IA
      </summary>
      <div className="flex flex-col gap-3 border-t border-linha px-4 pb-4 pt-3">
        <p className="text-sm text-texto-2">A IA usa o título, o intérprete e o tom. Cole a letra para receber os acordes posicionados em cima de cada linha; sem letra, vem só a sequência de acordes de cada parte.</p>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Letra (opcional)
          <textarea value={lyrics} onChange={(e) => setLyrics(e.target.value)} rows={6} maxLength={6000} spellCheck={false}
            placeholder={"Cole aqui a letra que a igreja já tem (encarte, CCLI, projeção).\nA IA não altera nenhuma palavra."}
            className="rounded-controle border border-borda bg-fundo p-3 font-normal" />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={generate} disabled={pending}>
            <Sparkles aria-hidden="true" size={16} />{pending && draft === null ? "Montando a cifra…" : draft === null ? "Gerar cifra" : "Gerar de novo"}
          </Button>
          <p className="text-xs text-texto-2">A IA não copia letras da internet: elas têm direito autoral.</p>
        </div>
        {error ? <p role="alert" className="text-sm text-perigo">{error}</p> : null}

        {draft !== null && preview !== null ? (
          <div className="flex flex-col gap-3" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">
                <span className="font-semibold">Rascunho{draft.key ? ` em ${draft.key}` : ""}</span>
                <span className="text-texto-2">: {CONFIDENCE_LABEL[draft.confidence]}.</span>
              </p>
              <AiNote>Gerado por IA. Toque junto com a gravação antes de usar.</AiNote>
            </div>
            {draft.notes ? <p className="text-sm text-texto-2">{draft.notes}</p> : null}
            {draft.harmonyOnly ? <p className="text-sm text-texto-2">Sem letra colada, a cifra traz só os acordes de cada parte.</p> : null}
            <div className="max-h-96 overflow-auto rounded-controle border border-linha bg-fundo p-4">
              <ChordSheet song={preview} tone="paper" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={apply} disabled={pending}>{pending ? "Salvando…" : applyLabel}</Button>
              <Button type="button" variant="secondary" onClick={() => setDraft(null)} disabled={pending}>Descartar</Button>
            </div>
          </div>
        ) : null}
      </div>
    </details>
  );
}
