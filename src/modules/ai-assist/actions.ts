"use server";

import { z } from "zod";
import { runAssist } from "@/lib/ai/assist";
import { ASSIST_LIMITS, PROMPT_VERSIONS } from "@/lib/ai/config";
import { buildBibleExplainPrompt, buildChordDraftPrompt, buildContentDraftPrompt, buildPastoralInsightsPrompt } from "@/lib/ai/prompts/assist";
import { CONTENT_TONES } from "./tones";
import { BibleExplainOutputSchema, ChordDraftOutputSchema, ContentDraftOutputSchema, PastoralInsightsOutputSchema } from "@/lib/ai/schemas/assist";
import { checkChordDraft } from "@/lib/ai/validators/chords";
import { can } from "@/lib/permissions/capabilities";
import { KEY_PATTERN } from "@/modules/repertoire/schemas";
import { cleanGeneratedText, onlyKnownNumbers, redactPersonalData } from "@/lib/ai/validators/assist";
import { resolveChurchContext } from "@/lib/auth/context";
import { findBookBySlug } from "@/lib/bible/books";
import { BIBLE_TRANSLATION_IDS, BIBLE_TRANSLATIONS, BibleUnavailableError, fetchChapter } from "@/lib/bible/client";
import { parseReference } from "@/lib/bible/reference";
import { fail, ok, zodFieldErrors, type Result } from "@/lib/result";
import { percent } from "@/modules/engagement/math";
import { getEngagementOverview } from "@/modules/engagement/queries";
import { listUpcomingEvents } from "@/modules/events/queries";

// ===== Rascunho de comunicado / devocional =====

const DraftInput = z.object({
  kind: z.enum(["announcement", "devotional"]),
  tone: z.enum(CONTENT_TONES),
  notes: z.string().trim().min(10, "Escreva ao menos uma frase sobre o assunto.").max(ASSIST_LIMITS.maxNotesChars, "Resuma em até 3.000 caracteres."),
  audienceLabel: z.string().trim().max(80).optional(),
  scriptureHint: z.string().trim().max(120).optional(),
}).strict();

export interface ContentDraft { readonly title: string; readonly body: string; readonly scriptureRef: string | null }

/** Referência bíblica no formato canônico, ou null se a IA citou algo que não existe. */
function canonicalReference(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value.trim() === "") return null;
  const ref = parseReference(value);
  if (ref === null) return null;
  const verses = ref.verseStart === null ? "" : `:${ref.verseStart}${ref.verseEnd !== null && ref.verseEnd !== ref.verseStart ? `-${ref.verseEnd}` : ""}`;
  return `${ref.book.name} ${ref.chapter}${verses}`;
}

/**
 * Gera um RASCUNHO de comunicado/devocional a partir das anotações da liderança. Volta para o formulário;
 * só vira conteúdo quando a pessoa revisa e clica em publicar/salvar.
 */
export async function draftContentAction(input: unknown): Promise<Result<ContentDraft>> {
  const parsed = DraftInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Dados inválidos.", zodFieldErrors(parsed.error.issues));
  const ctx = await resolveChurchContext();
  const canWrite = ctx.role === "admin" || Object.values(ctx.ministryPermissions).some((p) => p.includes("manage_content"));
  if (!canWrite) return fail("FORBIDDEN", "Apenas quem publica comunicados pode usar este assistente.");

  const result = await runAssist({
    churchId: ctx.churchId, userId: ctx.userId, kind: "content_draft", promptVersion: PROMPT_VERSIONS.contentDraft,
    messages: buildContentDraftPrompt({
      kind: parsed.data.kind, tone: parsed.data.tone, church: redactPersonalData(ctx.churchName).slice(0, 80),
      audience: redactPersonalData(parsed.data.audienceLabel ?? "toda a igreja"),
      notes: redactPersonalData(parsed.data.notes),
      scripture_hint: parsed.data.scriptureHint ? redactPersonalData(parsed.data.scriptureHint) : null,
    }),
    schema: ContentDraftOutputSchema,
    options: { maxTokens: 2_000, temperature: 0.6 },
  });
  if (!result.ok) return result;
  const title = cleanGeneratedText(result.data.title).slice(0, 200);
  const body = cleanGeneratedText(result.data.body).slice(0, 20_000);
  if (title.length < 2 || body.length < 1) return fail("AI_UNAVAILABLE", "A IA devolveu um texto vazio. Tente de novo com mais detalhes.");
  return ok({ title, body, scriptureRef: parsed.data.kind === "devotional" ? canonicalReference(result.data.scripture_ref) : null });
}

// ===== Explicação de passagem bíblica =====

const ExplainInput = z.object({
  book: z.string().regex(/^[a-z0-9-]{2,40}$/),
  chapter: z.number().int().min(1).max(150),
  verseStart: z.number().int().min(1).max(176).optional(),
  verseEnd: z.number().int().min(1).max(176).optional(),
  translation: z.enum(BIBLE_TRANSLATION_IDS as [string, ...string[]]),
}).strict().refine((v) => v.verseEnd === undefined || (v.verseStart !== undefined && v.verseEnd >= v.verseStart), { message: "Intervalo de versículos inválido." });

export interface PassageExplanation {
  readonly reference: string;
  readonly summary: string;
  readonly context: string;
  readonly keyPoints: readonly string[];
  readonly application: string;
  readonly prayer: string;
  /** A passagem pedida era maior que o limite e foi explicada só em parte. */
  readonly truncated: boolean;
}

/** Explica uma passagem. O texto bíblico é buscado no servidor (nunca vem do navegador) e é conteúdo público. */
export async function explainPassageAction(input: unknown): Promise<Result<PassageExplanation>> {
  const parsed = ExplainInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Passagem inválida.");
  const ctx = await resolveChurchContext();
  const book = findBookBySlug(parsed.data.book);
  if (book === undefined || parsed.data.chapter > book.chapters) return fail("NOT_FOUND", "Livro ou capítulo inexistente.");
  const translation = parsed.data.translation as (typeof BIBLE_TRANSLATION_IDS)[number];

  let chapter;
  try {
    chapter = await fetchChapter(translation, book, parsed.data.chapter);
  } catch (cause) {
    if (cause instanceof BibleUnavailableError) return fail("UNAVAILABLE", "Não foi possível carregar o texto bíblico agora. Tente de novo.");
    throw cause;
  }
  const start = parsed.data.verseStart ?? 1;
  const end = parsed.data.verseEnd ?? parsed.data.verseStart ?? chapter.verses.length;
  const wanted = chapter.verses.filter((v) => v.number >= start && v.number <= end);
  if (wanted.length === 0) return fail("NOT_FOUND", "Versículos inexistentes neste capítulo.");
  const used = wanted.slice(0, ASSIST_LIMITS.maxPassageVerses);
  const last = used[used.length - 1]?.number ?? start;
  const range = parsed.data.verseStart === undefined && used.length === chapter.verses.length ? "" : `:${start}${last !== start ? `-${last}` : ""}`;
  const reference = `${book.name} ${parsed.data.chapter}${range}`;

  const result = await runAssist({
    churchId: ctx.churchId, userId: ctx.userId, kind: "bible_explain", promptVersion: PROMPT_VERSIONS.bibleExplain,
    messages: buildBibleExplainPrompt({ reference, translation: BIBLE_TRANSLATIONS[translation].label, verses: used.map((v) => ({ n: v.number, text: v.text })) }),
    schema: BibleExplainOutputSchema,
    options: { maxTokens: 1_800, temperature: 0.3 },
  });
  if (!result.ok) return result;
  return ok({
    reference,
    summary: cleanGeneratedText(result.data.summary),
    context: cleanGeneratedText(result.data.context),
    keyPoints: result.data.key_points.map(cleanGeneratedText).filter((p) => p.length > 0),
    application: cleanGeneratedText(result.data.application),
    prayer: cleanGeneratedText(result.data.prayer),
    truncated: used.length < wanted.length,
  });
}

// ===== Sugestões pastorais (administração) =====

export interface PastoralInsights {
  readonly observations: readonly { readonly title: string; readonly detail: string }[];
  readonly actions: readonly string[];
}

const FOURTEEN_DAYS_MS = 14 * 24 * 3_600_000;

/**
 * Lê o engajamento AGREGADO dos últimos 30 dias e sugere observações e ações pastorais. Nenhum nome ou texto de
 * oração sai do servidor; frases que citem números ausentes dos dados são descartadas (a IA não inventa estatística).
 */
export async function pastoralInsightsAction(): Promise<Result<PastoralInsights>> {
  const ctx = await resolveChurchContext();
  if (ctx.role !== "admin") return fail("FORBIDDEN", "Apenas a administração vê as sugestões pastorais.");
  const [overview, events] = await Promise.all([getEngagementOverview(ctx.churchId), listUpcomingEvents(ctx.churchId, 50)]);
  const horizon = Date.now() + FOURTEEN_DAYS_MS;
  const payload = {
    period_days: overview.days,
    active_members: overview.activeMembers,
    announcements_published: overview.announcements,
    announcements_asking_attendance: overview.askedResponse,
    attendance_going: overview.going,
    attendance_not_going: overview.notGoing,
    people_who_responded: overview.responders,
    response_rate_percent: percent(overview.responders, overview.activeMembers),
    prayer_requests_open: overview.prayersOpen,
    prayer_requests_answered: overview.prayersAnswered,
    prayers_registered: overview.praying,
    intercessors: overview.intercessors,
    intercessor_rate_percent: percent(overview.intercessors, overview.activeMembers),
    upcoming_events_14_days: events.filter((e) => new Date(e.starts_at).getTime() <= horizon).length,
  } as const;

  const result = await runAssist({
    churchId: ctx.churchId, userId: ctx.userId, kind: "pastoral_insights", promptVersion: PROMPT_VERSIONS.pastoralInsights,
    messages: buildPastoralInsightsPrompt(payload), schema: PastoralInsightsOutputSchema, options: { maxTokens: 1_200, temperature: 0.4 },
  });
  if (!result.ok) return result;

  const allowed = new Set<number>([...Object.values(payload), 1, 2, 3, 4, 5, 6, 7, 30]);
  const observations = result.data.observations
    .map((o) => ({ title: cleanGeneratedText(o.title), detail: cleanGeneratedText(o.detail) }))
    .filter((o) => o.title.length > 0 && onlyKnownNumbers(`${o.title} ${o.detail}`, allowed));
  const actions = result.data.actions.map(cleanGeneratedText).filter((a) => a.length > 0 && onlyKnownNumbers(a, allowed));
  if (observations.length + actions.length === 0) return fail("AI_UNAVAILABLE", "As sugestões geradas não passaram na conferência dos números. Tente de novo.");
  return ok({ observations, actions });
}

// ===== Cifra com IA (repertório) =====

const ChordInput = z.object({
  title: z.string().trim().min(2, "Informe o título da música.").max(200),
  artist: z.string().trim().max(200).optional(),
  key: z.string().trim().regex(KEY_PATTERN, "Tom inválido.").optional(),
  lyrics: z.string().trim().max(ASSIST_LIMITS.maxLyricsChars, "Letra longa demais (até 6.000 caracteres).").optional(),
}).strict();

export interface ChordDraft {
  readonly chordpro: string;
  readonly key: string | null;
  readonly confidence: "alta" | "media" | "baixa";
  readonly notes: string | null;
  /** true = só harmonia (nenhuma letra foi colada). */
  readonly harmonyOnly: boolean;
}

/**
 * Monta um RASCUNHO de cifra. Com a letra que a igreja colou, a IA só posiciona acordes (a letra é conferida palavra
 * por palavra); sem letra, devolve só a harmonia. A IA nunca é fonte de letra (direitos autorais).
 */
export async function draftChordsAction(input: unknown): Promise<Result<ChordDraft>> {
  const parsed = ChordInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Dados inválidos.", zodFieldErrors(parsed.error.issues));
  const ctx = await resolveChurchContext();
  if (!can(ctx, "repertoire.manage")) return fail("FORBIDDEN", "Apenas quem cuida do repertório pode gerar cifras.");
  const lyrics = parsed.data.lyrics !== undefined && parsed.data.lyrics.length >= 10 ? redactPersonalData(parsed.data.lyrics) : null;

  const result = await runAssist({
    churchId: ctx.churchId, userId: ctx.userId, kind: "chord_draft", promptVersion: PROMPT_VERSIONS.chordDraft,
    messages: buildChordDraftPrompt({
      title: redactPersonalData(parsed.data.title), artist: parsed.data.artist ? redactPersonalData(parsed.data.artist) : null,
      key: parsed.data.key ?? null, lyrics,
    }),
    schema: ChordDraftOutputSchema,
    options: { maxTokens: 3_500, temperature: 0.2 },
  });
  if (!result.ok) return result;

  const check = checkChordDraft(result.data.chordpro, lyrics);
  if (!check.ok) {
    console.error("ai_chord_rejected", check.reason, check.detail.slice(0, 120));
    const message = check.reason === "lyrics_changed" ? "A IA alterou a letra, então o rascunho foi descartado. Tente de novo."
      : check.reason === "lyrics_invented" ? "A IA tentou escrever letra que não foi colada, então o rascunho foi descartado. Cole a letra ou tente de novo."
      : "A cifra gerada não passou na conferência de acordes. Tente de novo.";
    return fail("AI_UNAVAILABLE", message);
  }
  const key = result.data.key !== null && result.data.key !== undefined && KEY_PATTERN.test(result.data.key) ? result.data.key : parsed.data.key ?? null;
  return ok({ chordpro: check.chordpro, key, confidence: result.data.confidence, notes: result.data.notes ? cleanGeneratedText(result.data.notes).slice(0, 300) : null, harmonyOnly: lyrics === null });
}
