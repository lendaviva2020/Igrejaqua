import { getVercelOidcTokenSync } from "@vercel/oidc";
import { z } from "zod";

/** Versões de prompt registradas em ai_generation_runs.prompt_version (AI_ENGINE §2). */
export const PROMPT_VERSIONS = { schedule: "schedule-v1", repertoire: "repertoire-v1", contentDraft: "content-draft-v1", bibleExplain: "bible-explain-v1", pastoralInsights: "pastoral-insights-v1", chordDraft: "chord-draft-v1" } as const;

/** Repertório automático (job diário): janela, lote e tamanho do setlist. */
export const REPERTOIRE_LIMITS = {
  daysAhead: 5,
  sessionsPerRun: 10,
  minSongs: 3,
  maxSongs: 7,
  maxEligibleSongs: 150,
  maxNewSongs: 5,
  /** Música usada há menos que isto entra com aviso (não bloqueia). */
  recentDays: 14,
} as const;

/** Assistentes (rascunho de comunicado, explicação bíblica, sugestões pastorais). */
export const ASSIST_LIMITS = {
  perUserPerHour: 20,
  maxNotesChars: 3_000,
  maxPassageVerses: 60,
  maxDraftBodyChars: 4_000,
  maxLyricsChars: 6_000,
} as const;

/** Limites de custo, tamanho e abuso (AI_ENGINE §7). */
export const AI_LIMITS = {
  timeoutMs: 30_000,
  maxRetries: 2,
  maxOutputTokens: 1_500,
  maxCandidates: 60,
  maxSlots: 12,
  maxSlotCount: 10,
  perUserPerHour: 10,
  perChurchPerDay: 60,
} as const;

export interface AiConfig {
  /** Chave fixa (DeepSeek direto / chave do AI Gateway) ou resolvida a cada chamada (token OIDC da Vercel, que expira). */
  readonly apiKey: string | (() => string);
  readonly baseUrl: string;
  readonly model: string;
}

/** Modelo padrão no Vercel AI Gateway (id conferido em https://ai-gateway.vercel.sh/v1/models). Troque por AI_GATEWAY_MODEL. */
export const DEFAULT_GATEWAY_MODEL = "deepseek/deepseek-v4-flash";
const GATEWAY_BASE_URL = "https://ai-gateway.vercel.sh/v1";

const deepSeekSchema = z.object({
  DEEPSEEK_API_KEY: z.string().min(10),
  DEEPSEEK_BASE_URL: z.string().url().default("https://api.deepseek.com"),
  /** "deepseek-chat" é o nome estável da API oficial da DeepSeek (aponta para o modelo de chat vigente). */
  DEEPSEEK_MODEL: z.string().min(1).default("deepseek-chat"),
});
const gatewayModelSchema = z.string().regex(/^[a-z0-9-]+\/[A-Za-z0-9._:-]+$/, "use o formato provedor/modelo");

/**
 * Lê a configuração do provedor, nesta ordem:
 *  1. DeepSeek direto (DEEPSEEK_API_KEY; DEEPSEEK_MODEL opcional, padrão "deepseek-chat");
 *  2. Vercel AI Gateway com chave (AI_GATEWAY_API_KEY), para desenvolvimento local e CI;
 *  3. Vercel AI Gateway com o token OIDC do próprio deploy (VERCEL=1): nenhuma chave guardada no projeto.
 * Retorna null quando nada está disponível: o produto funciona 100% sem IA.
 */
export function parseAiConfig(env: Readonly<Record<string, string | undefined>>, oidcToken: () => string = defaultOidcToken): AiConfig | null {
  const direct = deepSeekSchema.safeParse({
    DEEPSEEK_API_KEY: env["DEEPSEEK_API_KEY"] || undefined,
    DEEPSEEK_BASE_URL: env["DEEPSEEK_BASE_URL"] || undefined,
    DEEPSEEK_MODEL: env["DEEPSEEK_MODEL"] || undefined,
  });
  if (direct.success) return { apiKey: direct.data.DEEPSEEK_API_KEY, baseUrl: direct.data.DEEPSEEK_BASE_URL.replace(/\/+$/, ""), model: direct.data.DEEPSEEK_MODEL };

  const model = gatewayModelSchema.safeParse(env["AI_GATEWAY_MODEL"] || DEFAULT_GATEWAY_MODEL);
  if (!model.success) return null;
  const gatewayKey = env["AI_GATEWAY_API_KEY"];
  if (gatewayKey !== undefined && gatewayKey.length >= 10) return { apiKey: gatewayKey, baseUrl: GATEWAY_BASE_URL, model: model.data };
  if (env["VERCEL"] === "1" && env["AI_DISABLED"] !== "1") return { apiKey: oidcToken, baseUrl: GATEWAY_BASE_URL, model: model.data };
  return null;
}

/** Token OIDC do deploy (vem no cabeçalho x-vercel-oidc-token de cada requisição; expira, por isso é lido a cada chamada). */
function defaultOidcToken(): string {
  return getVercelOidcTokenSync();
}
