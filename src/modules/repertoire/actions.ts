"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { resolveChurchContext } from "@/lib/auth/context";
import { can } from "@/lib/permissions/capabilities";
import { fail, fromPostgrestError, ok, zodFieldErrors, type Result } from "@/lib/result";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseChordPro, ChordProError } from "@/lib/chords/chordpro";
import { CreateSongSchema } from "./schemas";

export async function createSongAction(input: unknown): Promise<Result<{ songId: string }>> {
  const parsed = CreateSongSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dados inválidos.", zodFieldErrors(parsed.error.issues));
  const ctx = await resolveChurchContext();
  if (!can(ctx, "repertoire.manage")) return fail("FORBIDDEN", "Você não pode gerenciar o repertório.");
  try {
    parseChordPro(parsed.data.chordpro);
  } catch (e) {
    if (e instanceof ChordProError) return fail("VALIDATION", e.message, { chordpro: [e.message] });
    throw e;
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_song", {
    p_church: ctx.churchId,
    p_title: parsed.data.title,
    p_artist: parsed.data.artist ?? null,
    p_key: parsed.data.originalKey,
    p_chordpro: parsed.data.chordpro,
    p_bpm: parsed.data.bpm ?? null,
    p_reference_url: parsed.data.referenceUrl ?? null,
    p_album: parsed.data.album ?? null,
    p_time_signature: parsed.data.timeSignature ?? null,
    p_origin: parsed.data.origin,
    p_rights_confirmed: parsed.data.rightsConfirmed,
    p_source_type: parsed.data.sourceType,
    p_source_url: parsed.data.sourceUrl ?? null,
    p_attribution: parsed.data.artist ?? null,
  });
  if (error) return fromPostgrestError(error);
  revalidatePath("/repertorio");
  return ok({ songId: String(data) });
}

const UpdateChordsSchema = z.object({ versionId: z.string().uuid(), chordpro: z.string().min(1).max(64 * 1024) }).strict();

/** Troca a cifra de uma versão existente (ex.: depois de revisar o rascunho da "Cifra com IA"). */
export async function updateVersionChordsAction(input: unknown): Promise<Result<{ versionId: string }>> {
  const parsed = UpdateChordsSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Cifra inválida.");
  const ctx = await resolveChurchContext();
  if (!can(ctx, "repertoire.manage")) return fail("FORBIDDEN", "Você não pode gerenciar o repertório.");
  try {
    parseChordPro(parsed.data.chordpro);
  } catch (e) {
    if (e instanceof ChordProError) return fail("VALIDATION", e.message);
    throw e;
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("song_versions").update({ chordpro: parsed.data.chordpro })
    .eq("church_id", ctx.churchId).eq("id", parsed.data.versionId).select("id, song_id");
  if (error) return fromPostgrestError(error);
  const row = z.array(z.object({ id: z.string().uuid(), song_id: z.string().uuid() })).parse(data)[0];
  if (row === undefined) return fail("FORBIDDEN", "Você não pode alterar esta música.");
  revalidatePath(`/repertorio/${row.song_id}`);
  return ok({ versionId: row.id });
}
