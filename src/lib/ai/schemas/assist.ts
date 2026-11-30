import { z } from "zod";
import { ASSIST_LIMITS } from "@/lib/ai/config";

const text = (max: number) => z.string().trim().min(1).max(max);

/** Rascunho de comunicado/devocional. */
export const ContentDraftOutputSchema = z
  .object({ title: text(160), body: text(ASSIST_LIMITS.maxDraftBodyChars), scripture_ref: z.string().trim().max(120).nullable().optional() })
  .strict();
export type ContentDraftOutput = z.infer<typeof ContentDraftOutputSchema>;

/** Explicação de passagem bíblica. */
export const BibleExplainOutputSchema = z
  .object({
    summary: text(700),
    context: text(900),
    key_points: z.array(text(320)).min(2).max(5),
    application: text(700),
    prayer: text(500),
  })
  .strict();
export type BibleExplainOutput = z.infer<typeof BibleExplainOutputSchema>;

/** Sugestões pastorais a partir de números agregados. */
export const PastoralInsightsOutputSchema = z
  .object({
    observations: z.array(z.object({ title: text(90), detail: text(360) }).strict()).min(1).max(4),
    actions: z.array(text(240)).min(1).max(4),
  })
  .strict();
export type PastoralInsightsOutput = z.infer<typeof PastoralInsightsOutputSchema>;

/** Extrai JSON do texto do modelo e valida. Nunca confia no formato. */
export function parseAiJson<T>(rawText: string, schema: z.ZodType<T>): { ok: true; data: T } | { ok: false; reason: string } {
  const trimmed = rawText.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    return { ok: false, reason: "resposta não é JSON válido" };
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, reason: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
}

/** Cifra com IA: ChordPro + tom; a conferência da letra é feita depois, em validators/chords. */
export const ChordDraftOutputSchema = z
  .object({
    chordpro: z.string().trim().min(3).max(24_000),
    key: z.string().trim().max(4).nullable().optional(),
    confidence: z.enum(["alta", "media", "baixa"]),
    notes: z.string().trim().max(300).nullable().optional(),
  })
  .strict();
export type ChordDraftOutput = z.infer<typeof ChordDraftOutputSchema>;
