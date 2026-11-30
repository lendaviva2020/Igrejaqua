-- IGREJAQUA — "Cifra com IA" no repertório (rascunho de acordes; a pessoa revisa e salva).
-- A IA só posiciona acordes sobre a letra que a própria igreja colou, ou devolve só a harmonia (sem letra).
-- Quem pode: administração ou quem tem manage_repertoire em algum ministério.

alter type public.ai_run_kind add value if not exists 'chord_draft';

create or replace function public.ai_begin_assist_run(p_church uuid, p_kind text, p_prompt_version text, p_input_digest text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := (select auth.uid()); v_enabled boolean; v_consent timestamptz; v_id uuid;
begin
  if v_actor is null or not private.is_active_member(p_church) then raise exception 'sem acesso a esta igreja' using errcode = '42501'; end if;
  if p_kind not in ('content_draft', 'bible_explain', 'pastoral_insights', 'chord_draft') then raise exception 'tipo inválido' using errcode = '22023'; end if;
  if p_prompt_version is null or char_length(p_prompt_version) not between 1 and 40 then raise exception 'prompt_version inválida' using errcode = '22023'; end if;
  if p_input_digest is not null and p_input_digest !~ '^[0-9a-f]{64}$' then raise exception 'digest inválido' using errcode = '22023'; end if;
  if p_kind = 'content_draft' and not (private.has_church_role(p_church, array['admin']::public.membership_role[])
                                       or private.has_any_ministry_permission(p_church, array['manage_content']::public.ministry_permission[])) then
    raise exception 'sem permissão para escrever comunicados' using errcode = '42501';
  end if;
  if p_kind = 'chord_draft' and not (private.has_church_role(p_church, array['admin']::public.membership_role[])
                                     or private.has_any_ministry_permission(p_church, array['manage_repertoire']::public.ministry_permission[])) then
    raise exception 'sem permissão para editar o repertório' using errcode = '42501';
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
