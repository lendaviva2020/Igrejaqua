import type { ContentResponse } from "@/modules/content/schemas";

/** Porcentagem inteira, sem divisão por zero e limitada a 100. */
export function percent(part: number, whole: number): number {
  return whole <= 0 ? 0 : Math.round((Math.min(part, whole) / whole) * 100);
}

export interface Tally { readonly going: number; readonly notGoing: number; readonly mine: ContentResponse | null }

/** Aplica a troca de resposta da pessoa aos totais (para a resposta aparecer na hora, antes do servidor). */
export function applyResponse(t: Tally, next: ContentResponse | null): Tally {
  const going = t.going - (t.mine === "going" ? 1 : 0) + (next === "going" ? 1 : 0);
  const notGoing = t.notGoing - (t.mine === "not_going" ? 1 : 0) + (next === "not_going" ? 1 : 0);
  return { going: Math.max(going, 0), notGoing: Math.max(notGoing, 0), mine: next };
}
