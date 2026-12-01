import { parseBrlToCents } from "@/lib/payments/money";

/** Lançamento do livro-caixa: mesma leitura das contribuições (lib/payments/money), sem zero e com teto. */
export function parseMoneyToCents(input: string): number | null {
  const cents = parseBrlToCents(input);
  return cents !== null && cents > 0 && cents <= 100_000_000_000 ? cents : null;
}

export { formatCents } from "@/lib/payments/money";
