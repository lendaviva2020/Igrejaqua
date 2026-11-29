import "server-only";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CONTENT_RESPONSES, type ContentResponse } from "./schemas";

const Row = z.object({
  id: z.string().uuid(), kind: z.enum(["announcement", "devotional"]), title: z.string(), body_md: z.string(), status: z.enum(["draft", "scheduled", "published", "archived"]),
  audience: z.enum(["church", "ministry"]), ministry_id: z.string().uuid().nullable(), scripture_ref: z.string().nullable(), published_at: z.string().nullable(), publish_at: z.string().nullable(), created_at: z.string(),
  asks_response: z.boolean(),
});
export type ContentItem = z.infer<typeof Row>;
const CONTENT_COLUMNS = "id, kind, title, body_md, status, audience, ministry_id, scripture_ref, published_at, publish_at, created_at, asks_response";

/** RLS decide o que cada pessoa enxerga (publicados do público dela + rascunhos de quem gerencia). */
export async function listContent(churchId: string): Promise<readonly ContentItem[]> {
  const supabase = await createSupabaseServerClient();
  // Publica o que já venceu (complementa o pg_cron; falha aqui não impede a listagem).
  await supabase.rpc("publish_due_content", { p_church: churchId });
  const { data, error } = await supabase
    .from("announcements_and_devotionals")
    .select(CONTENT_COLUMNS)
    .eq("church_id", churchId)
    .is("deleted_at", null)
    .neq("status", "archived")
    .order("published_at", { ascending: false, nullsFirst: true })
    .limit(100);
  if (error) throw new Error(`Falha ao listar comunicados: ${error.message}`);
  return z.array(Row).parse(data);
}

const ReadingRow = z.object({ title: z.string(), scripture_ref: z.string() });
export type DailyReading = z.infer<typeof ReadingRow>;

/** Referência do devocional publicado mais recente (a RLS já filtra pelo público de quem lê); nenhum texto é inventado. */
export async function getLatestDevotionalReading(churchId: string): Promise<DailyReading | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("announcements_and_devotionals")
    .select("title, scripture_ref")
    .eq("church_id", churchId)
    .eq("kind", "devotional")
    .eq("status", "published")
    .is("deleted_at", null)
    .not("scripture_ref", "is", null)
    .order("published_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Falha ao buscar a leitura do dia: ${error.message}`);
  if (data === null) return null;
  const parsed = ReadingRow.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/** Comunicados e devocionais publicados mais recentes que a pessoa lê (RLS), para o painel. */
export async function listRecentPublished(churchId: string, limit: number): Promise<readonly ContentItem[]> {
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("publish_due_content", { p_church: churchId });
  const { data, error } = await supabase
    .from("announcements_and_devotionals")
    .select(CONTENT_COLUMNS)
    .eq("church_id", churchId)
    .eq("status", "published")
    .is("deleted_at", null)
    .order("published_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 20));
  if (error) throw new Error(`Falha ao listar comunicados recentes: ${error.message}`);
  return z.array(Row).parse(data);
}

const CountRow = z.object({ content_id: z.string().uuid(), going: z.number().int(), not_going: z.number().int(), my_response: z.enum(CONTENT_RESPONSES).nullable() });
export interface ResponseCounts { readonly going: number; readonly notGoing: number; readonly mine: ContentResponse | null }

/** Totais de "Eu vou"/"Não vou" por comunicado (todos que leem veem) e a resposta de quem pergunta. */
export async function getResponseCounts(churchId: string, contentIds: readonly string[]): Promise<ReadonlyMap<string, ResponseCounts>> {
  if (contentIds.length === 0) return new Map();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("content_response_counts", { p_church: churchId, p_ids: [...contentIds] });
  if (error) throw new Error(`Falha ao contar respostas: ${error.message}`);
  return new Map(z.array(CountRow).parse(data).map((r) => [r.content_id, { going: r.going, notGoing: r.not_going, mine: r.my_response }] as const));
}

const ResponderRow = z.object({ content_id: z.string().uuid(), membership_id: z.string().uuid(), response: z.enum(CONTENT_RESPONSES) });
const DirRow = z.object({ membership_id: z.string().uuid(), display_name: z.string() });
export interface Responders { readonly going: readonly string[]; readonly notGoing: readonly string[] }

/**
 * Nomes de quem respondeu. A RLS só devolve linhas de outras pessoas a quem gerencia o comunicado
 * (administração / manage_content do ministério); para os demais o mapa sai vazio.
 */
export async function getResponders(churchId: string, contentIds: readonly string[]): Promise<ReadonlyMap<string, Responders>> {
  if (contentIds.length === 0) return new Map();
  const supabase = await createSupabaseServerClient();
  const [rows, dir] = await Promise.all([
    supabase.from("content_responses").select("content_id, membership_id, response").eq("church_id", churchId).in("content_id", [...contentIds]).order("responded_at"),
    supabase.rpc("church_directory", { p_church: churchId }),
  ]);
  if (rows.error) throw new Error(`Falha ao listar respostas: ${rows.error.message}`);
  if (dir.error) throw new Error(`Falha ao carregar nomes: ${dir.error.message}`);
  const names = new Map(z.array(DirRow).parse(dir.data).map((d) => [d.membership_id, d.display_name] as const));
  const out = new Map<string, { going: string[]; notGoing: string[] }>();
  for (const r of z.array(ResponderRow).parse(rows.data)) {
    const name = names.get(r.membership_id);
    if (name === undefined) continue;
    const entry = out.get(r.content_id) ?? { going: [], notGoing: [] };
    (r.response === "going" ? entry.going : entry.notGoing).push(name);
    out.set(r.content_id, entry);
  }
  return out;
}
