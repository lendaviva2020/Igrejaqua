"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { resolveChurchContext } from "@/lib/auth/context";
import { can } from "@/lib/permissions/capabilities";
import { fail, fromPostgrestError, ok, zodFieldErrors, type Result } from "@/lib/result";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Favoritos (pessoais) e coleções (da igreja) do repertório. church_id vem sempre da sessão. */

const FavoriteSchema = z.object({ songId: z.string().uuid(), favorite: z.boolean() }).strict();

export async function setFavoriteSongAction(input: unknown): Promise<Result<{ favorite: boolean }>> {
  const parsed = FavoriteSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dados inválidos.");
  const ctx = await resolveChurchContext();
  const supabase = await createSupabaseServerClient();
  const { error } = parsed.data.favorite
    ? await supabase.from("song_favorites").upsert({ church_id: ctx.churchId, song_id: parsed.data.songId, membership_id: ctx.membershipId }, { onConflict: "church_id,song_id,membership_id", ignoreDuplicates: true })
    : await supabase.from("song_favorites").delete().eq("church_id", ctx.churchId).eq("song_id", parsed.data.songId).eq("membership_id", ctx.membershipId);
  if (error) return fromPostgrestError(error);
  revalidatePath("/repertorio");
  return ok({ favorite: parsed.data.favorite });
}

const CollectionSchema = z.object({
  name: z.string().trim().min(1, "Dê um nome à coleção.").max(80, "Nome com até 80 caracteres."),
  description: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(300).optional()),
}).strict();

export async function createCollectionAction(input: unknown): Promise<Result<{ id: string }>> {
  const parsed = CollectionSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Dados inválidos.", zodFieldErrors(parsed.error.issues));
  const ctx = await resolveChurchContext();
  if (!can(ctx, "repertoire.manage")) return fail("FORBIDDEN", "Apenas quem cuida do repertório cria coleções.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("song_collections").insert({ church_id: ctx.churchId, name: parsed.data.name, description: parsed.data.description ?? null, created_by: ctx.userId }).select("id").single();
  if (error) return error.code === "23505" ? fail("CONFLICT", "Já existe uma coleção com esse nome.") : fromPostgrestError(error);
  revalidatePath("/repertorio");
  return ok({ id: z.string().uuid().parse((data as { id: unknown }).id) });
}

const MembershipSchema = z.object({ collectionId: z.string().uuid(), songId: z.string().uuid(), inCollection: z.boolean() }).strict();

export async function setSongInCollectionAction(input: unknown): Promise<Result<{ inCollection: boolean }>> {
  const parsed = MembershipSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dados inválidos.");
  const ctx = await resolveChurchContext();
  if (!can(ctx, "repertoire.manage")) return fail("FORBIDDEN", "Apenas quem cuida do repertório altera coleções.");
  const supabase = await createSupabaseServerClient();
  const { collectionId, songId, inCollection } = parsed.data;
  if (inCollection) {
    const { count } = await supabase.from("song_collection_items").select("song_id", { count: "exact", head: true }).eq("church_id", ctx.churchId).eq("collection_id", collectionId);
    const { error } = await supabase.from("song_collection_items").upsert({ church_id: ctx.churchId, collection_id: collectionId, song_id: songId, position: Math.min(count ?? 0, 999) }, { onConflict: "church_id,collection_id,song_id", ignoreDuplicates: true });
    if (error) return fromPostgrestError(error);
  } else {
    const { error } = await supabase.from("song_collection_items").delete().eq("church_id", ctx.churchId).eq("collection_id", collectionId).eq("song_id", songId);
    if (error) return fromPostgrestError(error);
  }
  revalidatePath("/repertorio");
  revalidatePath(`/repertorio/${songId}`);
  return ok({ inCollection });
}
