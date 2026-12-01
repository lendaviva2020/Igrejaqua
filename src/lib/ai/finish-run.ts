import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Fecha uma execução de IA (status, modelo, tokens, saída e relatório da validação determinística).
 * Só o servidor grava isso (IQ-013): o banco não aceita mais que o navegador marque uma sugestão como "validada".
 * `actor` é quem abriu a execução (o banco confere). Falha aqui é registrada e não derruba a resposta.
 */
export async function finishAiRun(input: {
  readonly runId: string;
  readonly actor: string;
  readonly status: "generated" | "validated" | "validation_failed" | "error";
  readonly model: string | null;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly raw: unknown;
  readonly report: unknown;
}): Promise<void> {
  const { error } = await createSupabaseAdminClient().rpc("ai_finish_run_server", {
    p_run: input.runId, p_actor: input.actor, p_status: input.status, p_model: input.model ?? "",
    p_request_tokens: Math.max(0, Math.trunc(input.promptTokens)), p_response_tokens: Math.max(0, Math.trunc(input.completionTokens)),
    p_raw: input.raw ?? null, p_report: input.report ?? null,
  });
  if (error) console.error("ai_finish_failed", error.code);
}
