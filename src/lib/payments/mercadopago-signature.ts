import { createHmac, timingSafeEqual } from "node:crypto";

export interface WebhookSignatureInput {
  readonly xSignature: string | null;
  readonly xRequestId: string | null;
  /** Valor do query param `data.id`. */
  readonly dataId: string | null;
  readonly secret: string;
  /** Relógio injetável para testes (ms). */
  readonly nowMs?: number;
}

/**
 * Idade máxima aceita para `ts`. O Mercado Pago assina cada entrega (inclusive reenvios) com o horário do envio;
 * uma hora cobre atraso de fila e relógio sem permitir reaproveitar uma assinatura capturada dias depois.
 */
export const MAX_SIGNATURE_AGE_MS = 60 * 60 * 1000;

/** `ts` chega em milissegundos (formato atual) ou em segundos (formato antigo). */
function tsToMs(ts: string): number | null {
  if (!/^\d{9,16}$/.test(ts)) return null;
  const n = Number(ts);
  return n >= 1e12 ? n : n * 1000;
}

/**
 * Valida a assinatura de webhook do Mercado Pago: HMAC-SHA256 (hex) do manifesto
 * `id:<data.id minúsculo>;request-id:<x-request-id>;ts:<ts>;` (pares ausentes são omitidos),
 * chave = segredo da aplicação, comparado em tempo constante com `v1` do header `x-signature`.
 * Assinaturas mais velhas (ou mais novas) que {@link MAX_SIGNATURE_AGE_MS} são recusadas (reenvio de captura).
 */
export function verifyMercadoPagoSignature({ xSignature, xRequestId, dataId, secret, nowMs = Date.now() }: WebhookSignatureInput): boolean {
  if (!xSignature || secret.length === 0) return false;
  let ts: string | undefined;
  let v1: string | undefined;
  for (const part of xSignature.split(",")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key === "ts") ts = value;
    else if (key === "v1") v1 = value;
  }
  if (!ts || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) return false;
  const signedAt = tsToMs(ts);
  if (signedAt === null || Math.abs(nowMs - signedAt) > MAX_SIGNATURE_AGE_MS) return false;
  const manifest = `${dataId ? `id:${dataId.toLowerCase()};` : ""}${xRequestId ? `request-id:${xRequestId};` : ""}ts:${ts};`;
  const expected = createHmac("sha256", secret).update(manifest).digest();
  const received = Buffer.from(v1, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}
