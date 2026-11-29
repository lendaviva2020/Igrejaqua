/**
 * Camada determinística dos assistentes (AI_ENGINE §4): o código limpa a entrada antes de sair do servidor e
 * confere a saída; o modelo nunca é "corrigido", só filtrado.
 */

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
const CPF = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const PHONE = /(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?9?\d{4}[-\s]?\d{4}\b/g;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Remove dados pessoais óbvios (e-mail, CPF, telefone) e caracteres de controle do texto livre que vai ao provedor. */
export function redactPersonalData(input: string): string {
  return input.replace(CONTROL, "").replace(EMAIL, "[e-mail removido]").replace(CPF, "[documento removido]").replace(PHONE, "[telefone removido]");
}

/** Texto gerado pronto para a tela: sem caracteres de controle, sem marcação HTML e com quebras normalizadas. */
export function cleanGeneratedText(input: string): string {
  return input.replace(CONTROL, "").replace(/<[^>]{1,200}>/g, "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Números (inteiros e porcentagens) citados num texto. */
export function numbersIn(text: string): number[] {
  return [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", ".")));
}

/**
 * Sugestão pastoral só passa se cada número citado existir nos dados enviados (ou em porcentagens derivadas deles):
 * impede a IA de inventar estatística.
 */
export function onlyKnownNumbers(text: string, allowed: ReadonlySet<number>): boolean {
  return numbersIn(text).every((n) => allowed.has(n));
}
