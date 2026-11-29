"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { respondToContentAction } from "@/modules/content/actions";
import type { ContentResponse } from "@/modules/content/schemas";
import { applyResponse, type Tally } from "@/modules/engagement/math";

const pill = "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ambar disabled:opacity-60";

/**
 * "Eu vou" / "Não vou" de um comunicado. Todos veem os totais; tocar de novo na escolha atual desfaz a resposta.
 */
export function ResponseButtons({ contentId, going, notGoing, mine, title }: Tally & { contentId: string; title: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [tally, setOptimistic] = useOptimistic<Tally, ContentResponse | null>({ going, notGoing, mine }, applyResponse);

  const choose = (choice: ContentResponse): void => {
    const next = tally.mine === choice ? null : choice;
    setError(null);
    start(async () => {
      setOptimistic(next);
      const r = await respondToContentAction({ contentId, response: next });
      if (r.ok) router.refresh(); else setError(r.error.message);
    });
  };

  const total = tally.going + tally.notGoing;
  const share = total === 0 ? 0 : Math.round((tally.going / total) * 100);
  return (
    <div className="mt-3">
      <div role="group" aria-label={`Você vai? ${title}`} className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending} aria-pressed={tally.mine === "going"} onClick={() => choose("going")}
          className={cn(pill, tally.mine === "going" ? "border-ambar bg-ambar text-sobre-ambar" : "border-borda text-texto hover:bg-superficie-2")}>
          <Check aria-hidden="true" size={16} strokeWidth={2.25} />Eu vou
        </button>
        <button type="button" disabled={pending} aria-pressed={tally.mine === "not_going"} onClick={() => choose("not_going")}
          className={cn(pill, tally.mine === "not_going" ? "border-texto-2 bg-superficie-2 text-texto" : "border-borda text-texto-2 hover:bg-superficie-2 hover:text-texto")}>
          <X aria-hidden="true" size={16} strokeWidth={2.25} />Não vou
        </button>
        <p className="tabular text-sm text-texto-2" aria-live="polite">
          <strong className="font-semibold text-texto">{tally.going}</strong> {tally.going === 1 ? "vai" : "vão"}, {tally.notGoing} {tally.notGoing === 1 ? "não vai" : "não vão"}
        </p>
      </div>
      {total > 0 ? (
        <div aria-hidden="true" className="mt-2 h-1 w-full max-w-xs overflow-hidden rounded-full bg-superficie-2">
          <div className="h-full rounded-full bg-ambar transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${share}%` }} />
        </div>
      ) : null}
      {error ? <p role="alert" className="mt-2 text-sm text-perigo">{error}</p> : null}
    </div>
  );
}
