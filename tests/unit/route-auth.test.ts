import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const processDeliveries = vi.fn();
vi.mock("@/lib/notifications/deliver", () => ({ processDeliveries: (...args: unknown[]) => processDeliveries(...args) }));
vi.mock("@/modules/notifications/delivery-store", () => ({ createDeliveryStore: () => ({}) }));
vi.mock("@/lib/notifications/push", () => ({ createWebPushSender: () => ({}) }));

const syncChargeFromProvider = vi.fn();
vi.mock("@/modules/contributions/sync", () => ({ syncChargeFromProvider: (...args: unknown[]) => syncChargeFromProvider(...args) }));

const CRON = "segredo-do-cron-com-32-caracteres-x";
const WEBHOOK = "segredo-webhook-de-teste";

function cronRequest(auth: string | null): Request {
  return new Request("https://app.test/api/cron/deliver", { headers: auth === null ? {} : { authorization: auth } });
}

describe("/api/cron/deliver: autenticação", () => {
  beforeEach(() => { vi.unstubAllEnvs(); processDeliveries.mockReset(); });
  afterEach(() => vi.unstubAllEnvs());

  it("503 quando o agendador não está configurado", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const { GET } = await import("@/app/api/cron/deliver/route");
    expect((await GET(cronRequest(`Bearer ${CRON}`))).status).toBe(503);
  });
  it("401 sem header ou com segredo errado, e nada é processado", async () => {
    vi.stubEnv("CRON_SECRET", CRON);
    const { GET } = await import("@/app/api/cron/deliver/route");
    expect((await GET(cronRequest(null))).status).toBe(401);
    expect((await GET(cronRequest(`Bearer ${CRON}-errado`))).status).toBe(401);
    expect((await GET(cronRequest(CRON))).status).toBe(401);
    expect(processDeliveries).not.toHaveBeenCalled();
  });
  it("200 com o segredo certo", async () => {
    vi.stubEnv("CRON_SECRET", CRON);
    const { GET } = await import("@/app/api/cron/deliver/route");
    expect((await GET(cronRequest(`Bearer ${CRON}`))).status).toBe(200);
  });
});

function webhookRequest(opts: { dataId: string | null; ts: number; secret: string; requestId?: string }): NextRequest {
  const requestId = opts.requestId ?? "req-1";
  const manifest = `${opts.dataId ? `id:${opts.dataId.toLowerCase()};` : ""}request-id:${requestId};ts:${opts.ts};`;
  const v1 = createHmac("sha256", opts.secret).update(manifest).digest("hex");
  const query = opts.dataId === null ? "?type=payment" : `?type=payment&data.id=${opts.dataId}`;
  return new NextRequest(`https://app.test/api/webhooks/mercadopago${query}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": `ts=${opts.ts},v1=${v1}`, "x-request-id": requestId },
    body: JSON.stringify({ type: "payment", data: { id: "corpo-nao-assinado" } }),
  });
}

describe("/api/webhooks/mercadopago", () => {
  beforeEach(() => { vi.unstubAllEnvs(); syncChargeFromProvider.mockReset(); });
  afterEach(() => vi.unstubAllEnvs());

  it("503 sem segredo configurado", async () => {
    vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", "");
    const { POST } = await import("@/app/api/webhooks/mercadopago/route");
    expect((await POST(webhookRequest({ dataId: "123", ts: Date.now(), secret: WEBHOOK }))).status).toBe(503);
  });
  it("401 com assinatura de outro segredo ou velha; nada é sincronizado", async () => {
    vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", WEBHOOK);
    const { POST } = await import("@/app/api/webhooks/mercadopago/route");
    expect((await POST(webhookRequest({ dataId: "123", ts: Date.now(), secret: "outro-segredo-qualquer" }))).status).toBe(401);
    expect((await POST(webhookRequest({ dataId: "123", ts: Date.now() - 3 * 3600_000, secret: WEBHOOK }))).status).toBe(401);
    expect(syncChargeFromProvider).not.toHaveBeenCalled();
  });
  it("sincroniza só o data.id assinado da query, nunca o do corpo", async () => {
    vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", WEBHOOK);
    syncChargeFromProvider.mockResolvedValue("updated");
    const { POST } = await import("@/app/api/webhooks/mercadopago/route");
    expect((await POST(webhookRequest({ dataId: "123", ts: Date.now(), secret: WEBHOOK }))).status).toBe(200);
    expect(syncChargeFromProvider).toHaveBeenCalledWith("123");
    syncChargeFromProvider.mockClear();
    const semId = await POST(webhookRequest({ dataId: null, ts: Date.now(), secret: WEBHOOK }));
    expect(semId.status).toBe(200);
    expect(syncChargeFromProvider).not.toHaveBeenCalled();
  });
  it("500 quando a sincronização falha (o provedor reenvia)", async () => {
    vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", WEBHOOK);
    syncChargeFromProvider.mockRejectedValue(new Error("falha"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { POST } = await import("@/app/api/webhooks/mercadopago/route");
    expect((await POST(webhookRequest({ dataId: "123", ts: Date.now(), secret: WEBHOOK }))).status).toBe(500);
  });
});
