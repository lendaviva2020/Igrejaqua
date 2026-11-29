"use client";

import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { AiNote } from "@/components/ai/ai-note";
import { Button } from "@/components/ui/button";
import { pastoralInsightsAction, type PastoralInsights } from "@/modules/ai-assist/actions";

/** Leitura pastoral dos números do quadro (só agregados vão à IA; números inventados são descartados). */
export function PastoralInsightsPanel() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PastoralInsights | null>(null);

  const run = (): void => {
    setError(null);
    start(async () => {
      const r = await pastoralInsightsAction();
      if (r.ok) setData(r.data); else setError(r.error.message);
    });
  };

  return (
    <div className="mt-6 border-t border-linha pt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-sans text-base font-semibold">Sugestões pastorais</h3>
          <p className="text-sm text-texto-2">A IA lê só os números acima, sem nomes nem pedidos de oração.</p>
        </div>
        <Button type="button" variant={data === null ? "primary" : "secondary"} onClick={run} disabled={pending}>
          <Sparkles aria-hidden="true" size={16} />{pending ? "Analisando…" : data === null ? "Gerar sugestões" : "Gerar de novo"}
        </Button>
      </div>
      {error ? <p role="alert" className="mt-3 text-sm text-perigo">{error}</p> : null}
      {data !== null ? (
        <div className="mt-4 grid gap-5 md:grid-cols-2" aria-live="polite">
          <section aria-label="Observações">
            <h4 className="mb-2 font-sans text-sm font-semibold text-ambar-claro">O que os números mostram</h4>
            <ul className="flex flex-col gap-3">
              {data.observations.map((o, i) => <li key={i}><p className="font-semibold">{o.title}</p><p className="text-sm text-texto-2">{o.detail}</p></li>)}
            </ul>
          </section>
          <section aria-label="Ações sugeridas">
            <h4 className="mb-2 font-sans text-sm font-semibold text-ambar-claro">Próximos passos</h4>
            <ul className="flex list-disc flex-col gap-2 pl-5 text-sm marker:text-ambar">
              {data.actions.map((a, i) => <li key={i}>{a}</li>)}
            </ul>
          </section>
          <div className="md:col-span-2"><AiNote>Sugestões geradas por IA. A decisão é sempre da liderança.</AiNote></div>
        </div>
      ) : null}
    </div>
  );
}
