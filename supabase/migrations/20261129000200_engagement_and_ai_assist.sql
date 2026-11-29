-- IGREJAQUA — engajamento (quem vai ao que foi comunicado; quantos oram) e assistentes de IA consultivos.
--
-- 1. Comunicados podem pedir confirmação ("Eu vou" / "Não vou"). Todo membro que lê o comunicado vê os TOTAIS;
--    só quem gerencia o comunicado (administração para a igreja toda; quem tem manage_content no ministério) vê
--    os NOMES. Ninguém lê a resposta de outra pessoa pela API (RLS); os totais saem por RPC.
-- 2. Visão geral do engajamento da igreja (só administração): comunicados, presença confirmada, pedidos de oração,
--    intercessores — sempre agregados.
-- 3. Assistentes de IA (rascunho de comunicado/devocional, explicação de passagem, sugestões pastorais) registram cada
--    execução em ai_generation_runs (custo, modelo, prompt) sem guardar o texto. A IA nunca publica nada.

-- ===== 1. Confirmação em comunicados =====
alter table public.announcements_and_devotionals
  add column asks_response boolean not null default false;
comment on column public.announcements_and_devotionals.asks_response is 'Pede aos membros que digam se vão (Eu vou / Não vou).';

/** Mesma regra de leitura da política content_select, para uso em funções SECURITY DEFINER. */
create or replace function private.can_read_content(p_church uuid, p_content uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.announcements_and_devotionals a
     where a.church_id = p_church and a.id = p_content and private.is_active_member(a.church_id)
       and a.status = 'published' and a.deleted_at is null
       and (a.audience = 'church' or private.is_ministry_member(a.church_id, a.ministry_id)))
$$;

/** Quem gerencia o comunicado (vê os nomes de quem respondeu). */
create or replace function private.can_manage_content(p_church uuid, p_content uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.announcements_and_devotionals a
     where a.church_id = p_church and a.id = p_content
       and ((a.audience = 'church' and private.has_church_role(a.church_id, array['admin']::public.membership_role[]))
            or (a.audience = 'ministry' and private.has_ministry_permission(a.church_id, a.ministry_id, 'manage_content'))))
$$;
revoke all on function private.can_read_content(uuid, uuid), private.can_manage_content(uuid, uuid) from public, anon;
grant execute on function private.can_read_content(uuid, uuid), private.can_manage_content(uuid, uuid) to authenticated;

create type public.content_response_kind as enum ('going', 'not_going');

create table public.content_responses (
  church_id uuid not null,
  content_id uuid not null,
  membership_id uuid not null,
  response public.content_response_kind not null,
  responded_at timestamptz not null default now(),
  primary key (church_id, content_id, membership_id),
  foreign key (church_id, content_id) references public.announcements_and_devotionals (church_id, id) on delete cascade,
  foreign key (church_id, membership_id) references public.church_memberships (church_id, id)
);
create index content_responses_content_idx on public.content_responses (church_id, content_id, response);

alter table public.content_responses enable row level security;
revoke all on public.content_responses from anon, authenticated;
grant select, delete on public.content_responses to authenticated;
-- Só a própria pessoa responde, e só a comunicado publicado que ela lê e que pede confirmação.
grant insert (church_id, content_id, membership_id, response) on public.content_responses to authenticated;
-- O upsert ("Eu vou" ↔ "Não vou") reenvia todas as colunas; a política de UPDATE refaz todas as verificações.
grant update (church_id, content_id, membership_id, response) on public.content_responses to authenticated;

create or replace function private.content_asks_response(p_church uuid, p_content uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.asks_response from public.announcements_and_devotionals a where a.church_id = p_church and a.id = p_content), false)
$$;
revoke all on function private.content_asks_response(uuid, uuid) from public, anon;
grant execute on function private.content_asks_response(uuid, uuid) to authenticated;

create policy cresp_select on public.content_responses for select to authenticated
  using (membership_id = private.current_membership_id(church_id) or private.can_manage_content(church_id, content_id));
create policy cresp_insert on public.content_responses for insert to authenticated
  with check (membership_id = private.current_membership_id(church_id)
              and private.can_read_content(church_id, content_id) and private.content_asks_response(church_id, content_id));
create policy cresp_update on public.content_responses for update to authenticated
  using (membership_id = private.current_membership_id(church_id))
  with check (membership_id = private.current_membership_id(church_id)
              and private.can_read_content(church_id, content_id) and private.content_asks_response(church_id, content_id));
create policy cresp_delete on public.content_responses for delete to authenticated
  using (membership_id = private.current_membership_id(church_id));

create or replace function private.set_responded_at() returns trigger
language plpgsql set search_path = '' as $$ begin new.responded_at := now(); return new; end $$;
create trigger trg_content_responses_touch before update on public.content_responses
  for each row execute function private.set_responded_at();

/** Totais por comunicado (só dos que a pessoa pode ler) e a resposta dela. */
create or replace function public.content_response_counts(p_church uuid, p_ids uuid[])
returns table (content_id uuid, going bigint, not_going bigint, my_response public.content_response_kind)
language sql stable security definer set search_path = '' as $$
  select a.id,
         count(r.*) filter (where r.response = 'going'),
         count(r.*) filter (where r.response = 'not_going'),
         (select m.response from public.content_responses m
           where m.church_id = a.church_id and m.content_id = a.id and m.membership_id = private.current_membership_id(a.church_id))
    from public.announcements_and_devotionals a
    left join public.content_responses r on r.church_id = a.church_id and r.content_id = a.id
   where a.church_id = p_church and a.id = any (p_ids[1:200])
     and (private.can_read_content(a.church_id, a.id) or private.can_manage_content(a.church_id, a.id))
   group by a.id, a.church_id
$$;
revoke all on function public.content_response_counts(uuid, uuid[]) from public, anon;
grant execute on function public.content_response_counts(uuid, uuid[]) to authenticated;

-- ===== 2. Visão geral do engajamento (administração) =====
create or replace function public.church_engagement_overview(p_church uuid, p_days integer default 30)
returns table (
  active_members bigint, announcements bigint, asked_response bigint, going bigint, not_going bigint, responders bigint,
  prayers_open bigint, prayers_answered bigint, praying bigint, intercessors bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_since timestamptz;
begin
  if not private.has_church_role(p_church, array['admin']::public.membership_role[]) then
    raise exception 'apenas a administração vê a visão geral' using errcode = '42501';
  end if;
  v_since := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
  return query
  with ann as (
    select a.id, a.asks_response from public.announcements_and_devotionals a
     where a.church_id = p_church and a.kind = 'announcement' and a.status = 'published' and a.deleted_at is null and a.published_at >= v_since
  ), resp as (
    select r.* from public.content_responses r join ann on ann.id = r.content_id where r.church_id = p_church
  ), pr as (
    select p.id, p.status from public.prayer_requests p where p.church_id = p_church and p.created_at >= v_since and p.status in ('open', 'answered')
  ), pi as (
    select i.membership_id from public.prayer_interactions i join pr on pr.id = i.prayer_request_id where i.church_id = p_church
  )
  select (select count(*) from public.church_memberships m where m.church_id = p_church and m.status = 'active'),
         (select count(*) from ann), (select count(*) from ann where ann.asks_response),
         (select count(*) from resp where resp.response = 'going'), (select count(*) from resp where resp.response = 'not_going'),
         (select count(distinct resp.membership_id) from resp),
         (select count(*) from pr where pr.status = 'open'), (select count(*) from pr where pr.status = 'answered'),
         (select count(*) from pi), (select count(distinct pi.membership_id) from pi);
end $$;
revoke all on function public.church_engagement_overview(uuid, integer) from public, anon;
grant execute on function public.church_engagement_overview(uuid, integer) to authenticated;

-- ===== 3. Assistentes de IA =====
alter type public.ai_run_kind add value if not exists 'content_draft';
alter type public.ai_run_kind add value if not exists 'bible_explain';
alter type public.ai_run_kind add value if not exists 'pastoral_insights';

/**
 * Abre o registro de uma execução de assistente. Confere: membro ativo, IA ligada e consentida, permissão por tipo
 * e um teto diário por igreja (custo). O texto enviado não é gravado (só o hash).
 */
create or replace function public.ai_begin_assist_run(p_church uuid, p_kind text, p_prompt_version text, p_input_digest text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := (select auth.uid()); v_enabled boolean; v_consent timestamptz; v_id uuid;
begin
  if v_actor is null or not private.is_active_member(p_church) then raise exception 'sem acesso a esta igreja' using errcode = '42501'; end if;
  if p_kind not in ('content_draft', 'bible_explain', 'pastoral_insights') then raise exception 'tipo inválido' using errcode = '22023'; end if;
  if p_prompt_version is null or char_length(p_prompt_version) not between 1 and 40 then raise exception 'prompt_version inválida' using errcode = '22023'; end if;
  if p_input_digest is not null and p_input_digest !~ '^[0-9a-f]{64}$' then raise exception 'digest inválido' using errcode = '22023'; end if;
  if p_kind = 'content_draft' and not (private.has_church_role(p_church, array['admin']::public.membership_role[])
                                       or private.has_any_ministry_permission(p_church, array['manage_content']::public.ministry_permission[])) then
    raise exception 'sem permissão para escrever comunicados' using errcode = '42501';
  end if;
  if p_kind = 'pastoral_insights' and not private.has_church_role(p_church, array['admin']::public.membership_role[]) then
    raise exception 'apenas a administração' using errcode = '42501';
  end if;
  select st.ai_enabled, st.ai_data_sharing_consent_at into v_enabled, v_consent from public.church_settings st where st.church_id = p_church;
  if not coalesce(v_enabled, false) or v_consent is null then raise exception 'IA desativada para esta igreja' using errcode = '55000'; end if;
  if (select count(*) from public.ai_generation_runs r where r.church_id = p_church and r.created_at > now() - interval '1 day') >= 300 then
    raise exception 'limite diário de IA da igreja atingido' using errcode = '54000';
  end if;
  insert into public.ai_generation_runs (church_id, kind, status, requested_by, input_digest, prompt_version)
    values (p_church, p_kind::public.ai_run_kind, 'pending', v_actor, p_input_digest, p_prompt_version)
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.ai_begin_assist_run(uuid, text, text, text) from public, anon;
grant execute on function public.ai_begin_assist_run(uuid, text, text, text) to authenticated;
