"use client";

import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { AiNote } from "@/components/ai/ai-note";
import { Button } from "@/components/ui/button";
import { explainPassageAction, type PassageExplanation } from "@/modules/ai-assist/actions";

/**
 * Explicação da passagem com IA (resumo, contexto, ensinos, aplicação e oração). Usa o intervalo destacado
 * quando houver; senão, o capítulo (até 60 versículos).
 */
export function ExplainPassage({ book, chapter, translation, verseStart, verseEnd, label }: {
  book: string; chapter: number; translation: string; verseStart: number | null; verseEnd: number | null; label: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PassageExplanation | null>(null);

  const explain = (): void => {
    setError(null);
    start(async () => {
      const r = await explainPassageAction({
        book, chapter, translation,
        ...(verseStart !== null ? { verseStart } : {}),
        ...(verseStart !== null && verseEnd !== null ? { verseEnd } : {}),
      });
      if (r.ok) setData(r.data); else setError(r.error.message);
    });
  };

  return (
    <section aria-labelledby="explicacao" className="mb-8 max-w-prose">
      {data === null ? (
        <Button type="button" variant="secondary" onClick={explain} disabled={pending} aria-describedby={error ? "explicacao-erro" : undefined}>
          <Sparkles aria-hidden="true" size={16} className="text-ambar" />{pending ? "Preparando a explicação…" : `Explicar ${label} com IA`}
        </Button>
      ) : null}
      <h2 id="explicacao" className="sr-only">Explicação da passagem</h2>
      {error ? <p id="explicacao-erro" role="alert" className="mt-2 text-sm text-perigo">{error}</p> : null}
      {data !== null ? (
        <article className="rounded-superficie border border-ambar/40 bg-superficie p-5" aria-live="polite">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-display text-xl">{data.reference}</p>
            <AiNote>Explicação gerada por IA. Confira com a Bíblia e com a liderança.</AiNote>
          </div>
          <p className="text-lg leading-relaxed">{data.summary}</p>
          <h3 className="mt-5 font-sans text-sm font-semibold text-ambar-claro">Contexto</h3>
          <p className="mt-1 leading-relaxed text-texto-2">{data.context}</p>
          <h3 className="mt-5 font-sans text-sm font-semibold text-ambar-claro">Ensinos principais</h3>
          <ul className="mt-1 flex list-disc flex-col gap-1.5 pl-5 leading-relaxed marker:text-ambar">
            {data.keyPoints.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
          <h3 className="mt-5 font-sans text-sm font-semibold text-ambar-claro">Para viver hoje</h3>
          <p className="mt-1 leading-relaxed">{data.application}</p>
          <h3 className="mt-5 font-sans text-sm font-semibold text-ambar-claro">Oração</h3>
          <p className="mt-1 italic leading-relaxed text-texto-2">{data.prayer}</p>
          {data.truncated ? <p className="mt-4 text-xs text-texto-2">O capítulo é longo: a explicação cobre os primeiros 60 versículos. Destaque um trecho para explicar outra parte.</p> : null}
          <Button type="button" variant="quiet" className="mt-3" onClick={() => setData(null)}>Fechar explicação</Button>
        </article>
      ) : null}
    </section>
  );
}
