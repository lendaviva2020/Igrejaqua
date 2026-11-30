import "server-only";
import { createHash } from "node:crypto";
import type { z } from "zod";
import { AiUnavailableError, createDeepSeekClient, type AiClient, type ChatMessage, type CompletionOptions } from "@/lib/ai/client";
import { ASSIST_LIMITS, parseAiConfig } from "@/lib/ai/config";
import { parseAiJson } from "@/lib/ai/schemas/assist";
import { fail, fromPostgrestError, ok, type Result } from "@/lib/result";
import { allow } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AssistKind = "content_draft" | "bible_explain" | "pastoral_insights" | "chord_draft";

export interface AssistRequest<T> {
  readonly churchId: string;
  readonly userId: string;
  readonly kind: AssistKind;
  readonly promptVersion: string;
  readonly messages: readonly ChatMessage[];
  readonly schema: z.ZodType<T>;
  readonly options?: CompletionOptions;
}

export interface AssistDeps {
  readonly client?: AiClient;
}

/**
 * Pipeline dos assistentes: limite por pessoa → registro (o banco confere IA ligada, consentimento, permissão e teto
 * diário) → geração → validação do formato. Grava só hash da entrada, modelo e tokens: nenhum texto fica guardado.
 * O resultado é sempre um rascunho que a pessoa revisa; nada é publicado aqui.
 */
export async function runAssist<T>(req: AssistRequest<T>, deps: AssistDeps = {}): Promise<Result<T>> {
  const config = parseAiConfig(process.env);
  const client = deps.client ?? (config === null ? null : createDeepSeekClient(config));
  if (client === null) return fail("AI_UNAVAILABLE", "A inteligência artificial não está disponível neste servidor.");
  if (!(await allow(`ai:assist:${req.userId}`, ASSIST_LIMITS.perUserPerHour, 3600))) {
    return fail("RATE_LIMITED", "Você usou a IA muitas vezes na última hora. Tente de novo mais tarde.");
  }

  const digest = createHash("sha256").update(JSON.stringify(req.messages)).digest("hex");
  const supabase = await createSupabaseServerClient();
  const begin = await supabase.rpc("ai_begin_assist_run", { p_church: req.churchId, p_kind: req.kind, p_prompt_version: req.promptVersion, p_input_digest: digest });
  if (begin.error) {
    if (begin.error.code === "55000") return fail("FORBIDDEN", "A IA está desativada para esta igreja. A administração pode ativá-la em Configurações.");
    if (begin.error.code === "54000") return fail("RATE_LIMITED", "A igreja atingiu o limite diário de uso da IA. Amanhã o limite renova.");
    return fromPostgrestError(begin.error);
  }
  const runId = typeof begin.data === "string" ? begin.data : null;
  if (runId === null) return fail("INTERNAL", "Não foi possível registrar o uso da IA.");

  const finish = async (status: "generated" | "error", model: string | null, prompt: number, completion: number, report: Record<string, string> | null): Promise<void> => {
    const { error } = await supabase.rpc("ai_finish_run", {
      p_run: runId, p_status: status, p_model: model ?? "", p_request_tokens: prompt, p_response_tokens: completion, p_raw: null, p_report: report,
    });
    if (error) console.error("ai_assist_finish_failed", req.kind, error.code);
  };

  let result;
  try {
    result = await client.complete(req.messages, req.options);
  } catch (cause) {
    const reason = cause instanceof AiUnavailableError ? cause.reason : "network";
    console.error("ai_assist_unavailable", req.kind, reason, cause instanceof AiUnavailableError ? cause.message : "");
    await finish("error", null, 0, 0, { error: reason });
    return fail("AI_UNAVAILABLE", unavailableMessage(reason));
  }
  const parsed = parseAiJson(result.text, req.schema);
  if (!parsed.ok) {
    console.error("ai_assist_format", req.kind, parsed.reason.slice(0, 200));
    await finish("error", result.model, result.promptTokens, result.completionTokens, { error: "format" });
    return fail("AI_UNAVAILABLE", "A IA respondeu fora do formato esperado. Tente de novo.");
  }
  await finish("generated", result.model, result.promptTokens, result.completionTokens, null);
  return ok(parsed.data);
}

/** Mensagem que diz o que fazer, em vez de "tente de novo" quando tentar de novo não resolve. */
export function unavailableMessage(reason: string): string {
  switch (reason) {
    case "billing": return "A IA está pausada: a conta do provedor (Vercel AI Gateway) precisa de um cartão cadastrado ou de crédito. A administração resolve isso no painel da Vercel.";
    case "auth": return "O provedor de IA recusou a credencial do servidor. A administração precisa revisar a configuração da IA.";
    case "circuit_open": return "A IA teve várias falhas seguidas e está em pausa por alguns minutos. Tente de novo daqui a pouco.";
    default: return "O serviço de IA não respondeu agora. Tente de novo em instantes.";
  }
}
