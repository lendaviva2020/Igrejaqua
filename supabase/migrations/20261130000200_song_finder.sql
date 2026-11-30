-- IGREJAQUA — Smart Song Finder & Chord Library (Gate 1).
-- Auditoria: songs/song_versions/event_setlist já existem e são reaproveitados (tom por apresentação fica em
-- event_setlist.target_key; compasso, capo e BPM em song_versions). Esta migration acrescenta:
--   * origem e direitos de cada música (songs.content_origin + confirmação de quem cadastrou);
--   * song_sources  — de onde a música/cifra veio (link, tipo de fonte, situação de permissão);
--   * song_imports  — histórico de tentativas de importação (auditoria e limite de abuso), sem conteúdo;
--   * song_favorites, song_collections, song_collection_items — biblioteca pessoal e listas da igreja.
-- "song_licenses" do pedido foi modelado como colunas de songs + song_sources.permission_status: uma licença por
-- fonte, sem tabela extra sem uso. Nenhuma tabela permite compartilhar conteúdo entre igrejas.

create type public.song_content_origin as enum ('own', 'licensed', 'authorized', 'user_provided', 'public_domain');
create type public.song_source_type as enum ('youtube', 'spotify', 'cifraclub', 'letras', 'generic', 'manual', 'library', 'ai');
create type public.song_permission_status as enum ('identification_only', 'user_provided', 'licensed', 'authorized', 'public_domain');
create type public.song_import_status as enum ('identified', 'chords_found', 'no_chords', 'refused', 'failed', 'library_match');

-- ===== songs: álbum, origem e direitos =====
alter table public.songs
  add column album text check (char_length(album) <= 200),
  add column content_origin public.song_content_origin not null default 'user_provided',
  add column rights_confirmed_by uuid references public.profiles(id),
  add column rights_confirmed_at timestamptz,
  -- Redistribuir fora da igreja só é possível para conteúdo próprio ou de domínio público.
  add column redistribution_allowed boolean not null default false,
  add constraint songs_redistribution_check check (not redistribution_allowed or content_origin in ('own', 'public_domain'));
comment on column public.songs.content_origin is 'own = autoria da igreja; licensed = licença (ex.: CCLI); authorized = autorização do titular; user_provided = colado pela igreja sob responsabilidade dela; public_domain = domínio público.';

-- Toda música NOVA que não é de domínio público entra com a declaração de direito de uso de quem cadastrou.
-- (Só no INSERT: músicas anteriores a esta regra continuam editáveis.)
create or replace function private.song_rights_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.content_origin <> 'public_domain' and (new.rights_confirmed_at is null or new.rights_confirmed_by is null) then
    raise exception 'confirme que a igreja tem direito de usar esta cifra' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger trg_songs_rights_guard before insert on public.songs for each row execute function private.song_rights_guard();

create index songs_church_artist_idx on public.songs (church_id, lower(artist)) where deleted_at is null;

-- ===== Fontes de cada música =====
create table public.song_sources (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  song_id uuid not null,
  source_type public.song_source_type not null,
  source_url text check (source_url is null or (char_length(source_url) <= 2048 and source_url ~ '^https://[^\s]+$')),
  attribution text check (char_length(attribution) <= 300),
  permission_status public.song_permission_status not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (church_id, id),
  foreign key (church_id, song_id) references public.songs (church_id, id) on delete cascade
);
create index song_sources_song_idx on public.song_sources (church_id, song_id);

alter table public.song_sources enable row level security;
revoke all on public.song_sources from anon, authenticated;
grant select on public.song_sources to authenticated;
create policy song_sources_select on public.song_sources for select to authenticated
  using (exists (select 1 from public.songs s where s.church_id = song_sources.church_id and s.id = song_sources.song_id));
create trigger trg_audit_song_sources after insert or update or delete on public.song_sources for each row execute function private.audit_row_change();

-- ===== Histórico de importações (sem conteúdo: só o link/termo, fonte e resultado) =====
create table public.song_imports (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id),
  user_id uuid not null references public.profiles(id),
  submitted_url text check (submitted_url is null or char_length(submitted_url) <= 2048),
  query text check (query is null or char_length(query) <= 200),
  source_type public.song_source_type not null,
  import_status public.song_import_status not null,
  error_code text check (error_code is null or error_code ~ '^[a-z_-]{1,40}$'),
  song_id uuid,
  created_at timestamptz not null default now(),
  foreign key (church_id, song_id) references public.songs (church_id, id) on delete set null (song_id),
  check (submitted_url is not null or query is not null)
);
create index song_imports_church_idx on public.song_imports (church_id, created_at desc);

alter table public.song_imports enable row level security;
revoke all on public.song_imports from anon, authenticated;
grant select on public.song_imports to authenticated;
grant insert (church_id, user_id, submitted_url, query, source_type, import_status, error_code) on public.song_imports to authenticated;
create policy song_imports_select on public.song_imports for select to authenticated
  using (user_id = (select auth.uid()) or private.has_church_role(church_id, array['admin']::public.membership_role[]));
create policy song_imports_insert on public.song_imports for insert to authenticated
  with check (user_id = (select auth.uid())
              and private.has_any_ministry_permission(church_id, array['manage_repertoire']::public.ministry_permission[]));

-- ===== Favoritos (pessoais) =====
create table public.song_favorites (
  church_id uuid not null,
  song_id uuid not null,
  membership_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (church_id, song_id, membership_id),
  foreign key (church_id, song_id) references public.songs (church_id, id) on delete cascade,
  foreign key (church_id, membership_id) references public.church_memberships (church_id, id) on delete cascade
);
alter table public.song_favorites enable row level security;
revoke all on public.song_favorites from anon, authenticated;
grant select, delete on public.song_favorites to authenticated;
grant insert (church_id, song_id, membership_id) on public.song_favorites to authenticated;
create policy song_fav_select on public.song_favorites for select to authenticated
  using (membership_id = private.current_membership_id(church_id));
create policy song_fav_insert on public.song_favorites for insert to authenticated
  with check (membership_id = private.current_membership_id(church_id)
              and exists (select 1 from public.songs s where s.church_id = song_favorites.church_id and s.id = song_favorites.song_id and s.deleted_at is null));
create policy song_fav_delete on public.song_favorites for delete to authenticated
  using (membership_id = private.current_membership_id(church_id));

-- ===== Coleções da igreja (ex.: "Natal", "Ceia", "Abertura") =====
create table public.song_collections (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 300),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (church_id, id)
);
create unique index song_collections_name_idx on public.song_collections (church_id, lower(name));
create trigger trg_song_collections_updated before update on public.song_collections for each row execute function private.set_updated_at();

create table public.song_collection_items (
  church_id uuid not null,
  collection_id uuid not null,
  song_id uuid not null,
  position smallint not null default 0 check (position between 0 and 999),
  added_at timestamptz not null default now(),
  primary key (church_id, collection_id, song_id),
  foreign key (church_id, collection_id) references public.song_collections (church_id, id) on delete cascade,
  foreign key (church_id, song_id) references public.songs (church_id, id) on delete cascade
);

alter table public.song_collections enable row level security;
alter table public.song_collection_items enable row level security;
revoke all on public.song_collections, public.song_collection_items from anon, authenticated;
grant select, insert, update, delete on public.song_collections, public.song_collection_items to authenticated;
create policy song_coll_select on public.song_collections for select to authenticated using (private.is_active_member(church_id));
create policy song_coll_write on public.song_collections for all to authenticated
  using (private.has_any_ministry_permission(church_id, array['manage_repertoire']::public.ministry_permission[]))
  with check (private.has_any_ministry_permission(church_id, array['manage_repertoire']::public.ministry_permission[]));
create policy song_coll_items_select on public.song_collection_items for select to authenticated using (private.is_active_member(church_id));
create policy song_coll_items_write on public.song_collection_items for all to authenticated
  using (private.has_any_ministry_permission(church_id, array['manage_repertoire']::public.ministry_permission[]))
  with check (private.has_any_ministry_permission(church_id, array['manage_repertoire']::public.ministry_permission[]));
create trigger trg_audit_song_collections after insert or update or delete on public.song_collections for each row execute function private.audit_row_change();

-- ===== create_song: metadados, origem, fonte e declaração de direitos =====
drop function public.create_song(uuid, text, text, text, text, smallint, text);

/**
 * Cria música + versão padrão + fonte numa transação. Roda com os privilégios de quem chama (RLS de songs exige
 * manage_repertoire). Conteúdo que não é de domínio público só entra com a declaração de direito de uso.
 */
create function public.create_song(
  p_church uuid, p_title text, p_artist text, p_key text, p_chordpro text,
  p_bpm smallint default null, p_reference_url text default null,
  p_album text default null, p_time_signature text default null,
  p_origin public.song_content_origin default 'user_provided', p_rights_confirmed boolean default false,
  p_source_type public.song_source_type default 'manual', p_source_url text default null, p_attribution text default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_song uuid; v_actor uuid := (select auth.uid()); v_permission public.song_permission_status;
begin
  if p_origin <> 'public_domain' and not coalesce(p_rights_confirmed, false) then
    raise exception 'confirme que a igreja tem direito de usar esta cifra' using errcode = '23514';
  end if;
  if p_time_signature is not null and p_time_signature !~ '^(2|3|4|5|6|7|9|12)/(2|4|8)$' then
    raise exception 'compasso inválido' using errcode = '23514';
  end if;
  v_permission := case p_origin
    when 'public_domain' then 'public_domain' when 'licensed' then 'licensed' when 'authorized' then 'authorized'
    else 'user_provided' end;

  insert into public.songs (church_id, title, artist, album, default_key, reference_url, content_origin, rights_confirmed_by, rights_confirmed_at, redistribution_allowed, created_by)
  values (p_church, btrim(p_title), nullif(btrim(coalesce(p_artist, '')), ''), nullif(btrim(coalesce(p_album, '')), ''), p_key,
          nullif(btrim(coalesce(p_reference_url, '')), ''), p_origin,
          case when p_origin = 'public_domain' then null else v_actor end,
          case when p_origin = 'public_domain' then null else now() end,
          p_origin = 'public_domain', v_actor)
  returning id into v_song;
  insert into public.song_versions (church_id, song_id, original_key, chordpro, bpm, time_signature, status, is_default, created_by)
  values (p_church, v_song, p_key, p_chordpro, p_bpm, coalesce(p_time_signature, '4/4'), 'published', true, v_actor);
  insert into public.song_sources (church_id, song_id, source_type, source_url, attribution, permission_status, created_by)
  values (p_church, v_song, p_source_type, nullif(btrim(coalesce(p_source_url, '')), ''), nullif(btrim(coalesce(p_attribution, '')), ''), v_permission, v_actor);
  return v_song;
end $$;
revoke execute on function public.create_song(uuid, text, text, text, text, smallint, text, text, text, public.song_content_origin, boolean, public.song_source_type, text, text) from public, anon;
grant execute on function public.create_song(uuid, text, text, text, text, smallint, text, text, text, public.song_content_origin, boolean, public.song_source_type, text, text) to authenticated;

-- song_sources só é escrita pela função acima (security invoker): precisa de insert para quem gerencia repertório.
grant insert (church_id, song_id, source_type, source_url, attribution, permission_status, created_by) on public.song_sources to authenticated;
create policy song_sources_insert on public.song_sources for insert to authenticated
  with check (private.has_any_ministry_permission(church_id, array['manage_repertoire']::public.ministry_permission[]) and created_by = (select auth.uid()));
