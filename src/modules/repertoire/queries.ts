import "server-only";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SongRowSchema, VersionRowSchema, type SongRow, type VersionRow } from "./schemas";

export async function listSongs(churchId: string): Promise<readonly SongRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("songs")
    .select("id, title, artist, default_key")
    .eq("church_id", churchId)
    .is("deleted_at", null)
    .order("title", { ascending: true })
    .limit(500);
  if (error) throw new Error(`Falha ao listar músicas: ${error.message}`);
  return z.array(SongRowSchema).parse(data);
}

export async function getDefaultVersionBySong(churchId: string, songId: string): Promise<VersionRow | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("song_versions")
    .select("id, song_id, label, original_key, chordpro, bpm, capo, songs(title, artist, copyright_notice, reference_url)")
    .eq("church_id", churchId)
    .eq("song_id", songId)
    .is("deleted_at", null)
    .order("is_default", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Falha ao carregar versão: ${error.message}`);
  return data === null ? null : VersionRowSchema.parse(data);
}

export async function getVersion(churchId: string, versionId: string): Promise<VersionRow | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("song_versions")
    .select("id, song_id, label, original_key, chordpro, bpm, capo, songs(title, artist, copyright_notice, reference_url)")
    .eq("church_id", churchId)
    .eq("id", versionId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(`Falha ao carregar versão: ${error.message}`);
  return data === null ? null : VersionRowSchema.parse(data);
}

const LibrarySongRow = z.object({
  id: z.string().uuid(), title: z.string(), artist: z.string().nullable(), default_key: z.string().nullable(),
  album: z.string().nullable(), tags: z.array(z.string()), created_at: z.string(),
});
export type LibrarySongRow = z.infer<typeof LibrarySongRow>;

/** Biblioteca da igreja com os campos usados por busca e filtros (a RLS limita à igreja e às não excluídas). */
export async function listSongsForLibrary(churchId: string): Promise<readonly LibrarySongRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("songs")
    .select("id, title, artist, default_key, album, tags, created_at")
    .eq("church_id", churchId)
    .is("deleted_at", null)
    .order("title", { ascending: true })
    .limit(1000);
  if (error) throw new Error(`Falha ao listar músicas: ${error.message}`);
  return z.array(LibrarySongRow).parse(data);
}

/** Músicas favoritas de quem está logado (a RLS só devolve os próprios favoritos). */
export async function listMyFavoriteSongIds(churchId: string): Promise<ReadonlySet<string>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("song_favorites").select("song_id").eq("church_id", churchId);
  if (error) throw new Error(`Falha ao listar favoritos: ${error.message}`);
  return new Set(z.array(z.object({ song_id: z.string().uuid() })).parse(data).map((r) => r.song_id));
}

const CollectionRow = z.object({
  id: z.string().uuid(), name: z.string(), description: z.string().nullable(),
  song_collection_items: z.array(z.object({ song_id: z.string().uuid(), position: z.number() })),
});
export interface SongCollection { readonly id: string; readonly name: string; readonly description: string | null; readonly songIds: readonly string[] }

export async function listCollections(churchId: string): Promise<readonly SongCollection[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("song_collections").select("id, name, description, song_collection_items(song_id, position)").eq("church_id", churchId).order("name");
  if (error) throw new Error(`Falha ao listar coleções: ${error.message}`);
  return z.array(CollectionRow).parse(data).map((c) => ({
    id: c.id, name: c.name, description: c.description,
    songIds: [...c.song_collection_items].sort((a, b) => a.position - b.position).map((i) => i.song_id),
  }));
}

const SourceRow = z.object({ source_type: z.string(), source_url: z.string().nullable(), attribution: z.string().nullable(), permission_status: z.string(), created_at: z.string() });
export type SongSourceRow = z.infer<typeof SourceRow>;

/** Origem e direitos de uma música (exibidos na página da música). */
export async function getSongProvenance(churchId: string, songId: string): Promise<{ origin: string | null; album: string | null; timeSignature: string | null; sources: readonly SongSourceRow[] }> {
  const supabase = await createSupabaseServerClient();
  const [song, sources, version] = await Promise.all([
    supabase.from("songs").select("content_origin, album").eq("church_id", churchId).eq("id", songId).maybeSingle(),
    supabase.from("song_sources").select("source_type, source_url, attribution, permission_status, created_at").eq("church_id", churchId).eq("song_id", songId).order("created_at"),
    supabase.from("song_versions").select("time_signature").eq("church_id", churchId).eq("song_id", songId).is("deleted_at", null).order("is_default", { ascending: false }).limit(1).maybeSingle(),
  ]);
  for (const r of [song, sources, version]) if (r.error) throw new Error(`Falha ao carregar a origem da música: ${r.error.message}`);
  const s = z.object({ content_origin: z.string(), album: z.string().nullable() }).nullable().parse(song.data);
  const v = z.object({ time_signature: z.string() }).nullable().parse(version.data);
  return { origin: s?.content_origin ?? null, album: s?.album ?? null, timeSignature: v?.time_signature ?? null, sources: z.array(SourceRow).parse(sources.data) };
}
