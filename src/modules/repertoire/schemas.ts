import { z } from "zod";

export const KEY_PATTERN = /^[A-G][#b]?m?$/;
export const MUSICAL_KEYS = ["C","C#","Db","D","Eb","E","F","F#","Gb","G","Ab","A","Bb","B","Cm","C#m","Dm","Ebm","Em","Fm","F#m","Gm","G#m","Am","Bbm","Bm"] as const;

export const TIME_SIGNATURES = ["4/4", "3/4", "2/4", "6/8", "12/8", "2/2", "5/4", "7/8", "9/8"] as const;
export const SONG_ORIGINS = ["user_provided", "licensed", "authorized", "own"] as const;
export type SongOrigin = (typeof SONG_ORIGINS)[number];
export const SONG_ORIGIN_LABEL: Readonly<Record<SongOrigin, string>> = {
  user_provided: "Cifra que a igreja já tem (colada ou digitada)",
  licensed: "Licenciada (ex.: CCLI)",
  authorized: "Autorizada pelo autor ou editora",
  own: "Música própria da igreja",
};
export const SONG_SOURCE_TYPES = ["youtube", "spotify", "cifraclub", "letras", "generic", "manual", "ai"] as const;

export const CreateSongSchema = z
  .object({
    title: z.string().trim().min(1, "Informe o título").max(200),
    artist: z.string().trim().max(200).optional(),
    originalKey: z.string().regex(KEY_PATTERN, "Tonalidade inválida"),
    chordpro: z.string().max(65536, "Cifra grande demais (máx. 64 KB)"),
    // Campo opcional: vazio chega do formulário como "" e não pode virar 0 (reprovaria o mínimo).
    // Link de referência (vídeo/áudio para ensaiar): opcional, só https — vira <a href> na página da música.
    referenceUrl: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z.string().trim().max(500, "Link longo demais (máx. 500 caracteres)").url("Use um link completo, começando com https://").refine((v) => v.startsWith("https://"), "Use um link seguro, começando com https://").optional(),
    ),
    bpm: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number().int("Use um número inteiro de BPM").min(30, "BPM entre 30 e 300").max(300, "BPM entre 30 e 300").optional()),
    album: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(200).optional()),
    timeSignature: z.enum(TIME_SIGNATURES).optional(),
    /** De onde veio o conteúdo; "public_domain" só vem do servidor (Biblioteca aberta), nunca deste formulário. */
    origin: z.enum(SONG_ORIGINS).default("user_provided"),
    /** Confirmação explícita de quem cadastra: obrigatória para salvar. */
    rightsConfirmed: z.literal(true, { message: "Confirme que a igreja tem direito de usar esta cifra." }),
    sourceType: z.enum(SONG_SOURCE_TYPES).default("manual"),
    sourceUrl: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(2048).url().refine((v) => v.startsWith("https://"), "Fonte precisa ser https").optional()),
  })
  .strict();
export type CreateSongInput = z.infer<typeof CreateSongSchema>;

export const SongRowSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  artist: z.string().nullable(),
  default_key: z.string().nullable(),
});
export const VersionRowSchema = z.object({
  id: z.string().uuid(),
  song_id: z.string().uuid(),
  label: z.string(),
  original_key: z.string(),
  chordpro: z.string(),
  bpm: z.number().nullable(),
  capo: z.number().nullable(),
  songs: z.object({ title: z.string(), artist: z.string().nullable(), copyright_notice: z.string().nullable(), reference_url: z.string().nullable() }),
});
export type SongRow = z.infer<typeof SongRowSchema>;
export type VersionRow = z.infer<typeof VersionRowSchema>;
