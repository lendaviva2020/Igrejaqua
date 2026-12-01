/**
 * Fonte única de leitura de valores em reais (contribuições e financeiro). Aceita "50", "50,5", "1.250,00",
 * "1250.00" e "10.50": com vírgula, a vírgula é decimal e os pontos são milhar; sem vírgula, o ponto só é milhar
 * quando separa grupos de exatamente 3 dígitos ("1.250"), senão é decimal ("10.50" = R$ 10,50 — teclado numérico
 * do celular usa ponto). Retorna centavos inteiros (sem ponto flutuante) ou null se inválido.
 */
export function parseBrlToCents(input: string): number | null {
  const raw = input.trim().replace(/^R\$\s*/i, "");
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$|^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw.replace(/\.(?=\d{3}(\.|$))/g, "");
  const [whole = "0", fraction = ""] = normalized.split(".");
  if (whole.length > 12) return null;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export function formatCents(cents: number): string {
  return brl.format(cents / 100);
}
