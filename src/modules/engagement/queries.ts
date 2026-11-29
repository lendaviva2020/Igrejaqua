import "server-only";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const OverviewRow = z.object({
  active_members: z.number().int(), announcements: z.number().int(), asked_response: z.number().int(),
  going: z.number().int(), not_going: z.number().int(), responders: z.number().int(),
  prayers_open: z.number().int(), prayers_answered: z.number().int(), praying: z.number().int(), intercessors: z.number().int(),
});

/** Engajamento agregado da igreja (nunca por pessoa). Só a administração consegue ler (o banco recusa os demais). */
export interface EngagementOverview {
  readonly days: number;
  readonly activeMembers: number;
  readonly announcements: number;
  readonly askedResponse: number;
  readonly going: number;
  readonly notGoing: number;
  readonly responders: number;
  readonly prayersOpen: number;
  readonly prayersAnswered: number;
  readonly praying: number;
  readonly intercessors: number;
}

export const OVERVIEW_DAYS = 30;

export async function getEngagementOverview(churchId: string, days: number = OVERVIEW_DAYS): Promise<EngagementOverview> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("church_engagement_overview", { p_church: churchId, p_days: days });
  if (error) throw new Error(`Falha ao calcular o engajamento: ${error.message}`);
  const row = z.array(OverviewRow).length(1).parse(data)[0];
  if (row === undefined) throw new Error("Engajamento sem resultado");
  return {
    days, activeMembers: row.active_members, announcements: row.announcements, askedResponse: row.asked_response,
    going: row.going, notGoing: row.not_going, responders: row.responders,
    prayersOpen: row.prayers_open, prayersAnswered: row.prayers_answered, praying: row.praying, intercessors: row.intercessors,
  };
}

