-- IGREJAQUA — endurecimento de segurança e integridade (auditoria docs/audits/full-system-audit, itens IQ-xxx).
--
--  IQ-001  ministry_memberships: UPDATE só nas colunas do formulário; dono/ministério/igreja do vínculo imutáveis
--          (trocar membership_id transferia as permissões de outra pessoa); vínculos passam a ser auditados.
--  IQ-002  Poder de administração exige o segundo fator (aal2) também no banco, não só na tela.
--  IQ-019  Permissões de ministério não valem em igreja suspensa.
--  IQ-013  ai_finish_run só pelo servidor (service role): o cliente não grava "validado", relatório ou tokens.
--  IQ-014  Cota de IA por pessoa (além da cota da igreja), para um membro não esgotar a da igreja inteira.
--  IQ-015  Limites de taxa no próprio banco para inserções diretas (cobranças Pix, igrejas, pedidos de oração).
--  IQ-017  Origem "domínio público" só para música da Biblioteca aberta.
--  IQ-021  UPDATE por coluna em churches, church_memberships e profiles.
--  IQ-018  Inscrição de push só para provedores de push conhecidos e sem roubar a inscrição de outra pessoa.
--  IQ-037  Reescalar a mesma pessoa e função depois de cancelar/recusar.
--  IQ-032  Cobranças pendentes expiram.
--  IQ-030  Escala cancelada avisa a pessoa; recusa avisa quem monta a escala.

-- ===== IQ-002: administração só com aal2 =====
create or replace function private.session_is_aal2() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
$$;
grant execute on function private.session_is_aal2() to authenticated;

create or replace function private.has_church_role(p_church uuid, p_roles public.membership_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.church_memberships m
    join public.churches c on c.id = m.church_id
    where m.church_id = p_church
      and m.user_id = (select auth.uid())
      and m.status = 'active' and c.status = 'active'
      and m.role = any (p_roles)
      -- Papel de administração só vale com o segundo fator confirmado nesta sessão (mesma regra do app).
      and (m.role <> 'admin' or private.session_is_aal2()));
$$;

-- ===== IQ-019: ministério de igreja suspensa não concede permissão =====
create or replace function private.has_ministry_permission(p_church uuid, p_ministry uuid, p_perm public.ministry_permission)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_church_role(p_church, array['admin']::public.membership_role[])
      or exists (
        select 1
        from public.ministry_memberships mm
        join public.ministry_permissions mp on mp.ministry_membership_id = mm.id and mp.church_id = mm.church_id
        join public.churches c on c.id = mm.church_id and c.status = 'active'
        where mm.church_id = p_church and mm.ministry_id = p_ministry and mm.active
          and mm.membership_id = private.current_membership_id(p_church)
          and mp.permission = p_perm);
$$;

create or replace function private.has_any_ministry_permission(p_church uuid, p_perms public.ministry_permission[])
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_church_role(p_church, array['admin']::public.membership_role[])
      or exists (
        select 1
        from public.ministry_memberships mm
        join public.ministry_permissions mp on mp.ministry_membership_id = mm.id and mp.church_id = mm.church_id
        join public.churches c on c.id = mm.church_id and c.status = 'active'
        where mm.church_id = p_church and mm.active
          and mm.membership_id = private.current_membership_id(p_church)
          and mp.permission = any (p_perms));
$$;

-- ===== IQ-001: vínculos de ministério =====
revoke update on public.ministry_memberships from authenticated;
grant update (role, active, instruments, voice_part, vocal_range_low, vocal_range_high) on public.ministry_memberships to authenticated;

create or replace function private.ministry_membership_identity_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.church_id is distinct from old.church_id or new.ministry_id is distinct from old.ministry_id or new.membership_id is distinct from old.membership_id then
    raise exception 'o vínculo não pode mudar de pessoa, ministério ou igreja' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_ministry_memberships_identity before update on public.ministry_memberships
  for each row execute function private.ministry_membership_identity_guard();
create trigger trg_audit_ministry_memberships after insert or update or delete on public.ministry_memberships
  for each row execute function private.audit_row_change();

-- ===== IQ-021: UPDATE por coluna =====
revoke update on public.churches, public.church_memberships, public.profiles from authenticated;
grant update (name, legal_name, document_number, timezone) on public.churches to authenticated;
grant update (role, status) on public.church_memberships to authenticated;
grant update (full_name, display_name, phone) on public.profiles to authenticated;

-- ===== IQ-013: fechamento de execução de IA só pelo servidor =====
revoke execute on function public.ai_finish_run(uuid, public.ai_run_status, text, integer, integer, jsonb, jsonb) from authenticated;

/** Versão do servidor (service role): confere que a execução é de quem a abriu e limita tokens. */
create or replace function public.ai_finish_run_server(
  p_run uuid, p_actor uuid, p_status public.ai_run_status, p_model text, p_request_tokens integer, p_response_tokens integer, p_raw jsonb, p_report jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_run public.ai_generation_runs%rowtype;
begin
  if p_status not in ('generated','validated','validation_failed','error') then
    raise exception 'status inválido para finalização' using errcode = '22023';
  end if;
  if coalesce(p_request_tokens, 0) not between 0 and 2000000 or coalesce(p_response_tokens, 0) not between 0 and 200000 then
    raise exception 'contagem de tokens inválida' using errcode = '22023';
  end if;
  select * into v_run from public.ai_generation_runs r where r.id = p_run for update;
  if not found or v_run.requested_by is distinct from p_actor then
    raise exception 'execução não encontrada' using errcode = '42501';
  end if;
  if v_run.status not in ('pending','generated') then
    raise exception 'execução já finalizada' using errcode = '23514';
  end if;
  update public.ai_generation_runs
     set status = p_status, model = left(p_model, 80), request_token_count = p_request_tokens,
         response_token_count = p_response_tokens, raw_output = p_raw, validation_report = p_report
   where id = p_run;
end $$;
revoke all on function public.ai_finish_run_server(uuid, uuid, public.ai_run_status, text, integer, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ai_finish_run_server(uuid, uuid, public.ai_run_status, text, integer, integer, jsonb, jsonb) to service_role;

-- ===== IQ-014: cota de IA por pessoa =====
create or replace function private.ai_person_quota_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.requested_by is not null and (
       select count(*) from public.ai_generation_runs r
        where r.requested_by = new.requested_by and r.church_id = new.church_id and r.created_at > now() - interval '1 day') >= 60 then
    raise exception 'limite diário de IA desta pessoa atingido' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger trg_ai_runs_person_quota before insert on public.ai_generation_runs
  for each row execute function private.ai_person_quota_guard();

-- ===== IQ-015: limites de taxa no banco =====
create or replace function private.pix_charge_rate_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.pix_charges c
       where c.church_id = new.church_id and c.membership_id = new.membership_id and c.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'muitas contribuições em pouco tempo; tente mais tarde' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger trg_pix_charges_rate before insert on public.pix_charges
  for each row execute function private.pix_charge_rate_guard();

create or replace function private.church_creation_rate_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.created_by is not null and (select count(*) from public.churches c
       where c.created_by = new.created_by and c.created_at > now() - interval '1 day') >= 3 then
    raise exception 'limite de igrejas criadas por dia atingido' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger trg_churches_rate before insert on public.churches
  for each row execute function private.church_creation_rate_guard();

create or replace function private.prayer_rate_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.prayer_request_authors a
        join public.prayer_requests p on p.church_id = a.church_id and p.id = a.prayer_request_id
       where a.church_id = new.church_id and a.membership_id = new.membership_id and p.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'muitos pedidos de oração em pouco tempo; tente mais tarde' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger trg_prayer_authors_rate before insert on public.prayer_request_authors
  for each row execute function private.prayer_rate_guard();

-- ===== IQ-017: "domínio público" só para a Biblioteca aberta =====
create or replace function private.song_public_domain_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.content_origin = 'public_domain' and coalesce(new.reference_url, '') !~ '^https://worshipcommons\.org/songs/' then
    raise exception 'só músicas da Biblioteca aberta entram como domínio público' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger trg_songs_public_domain before insert or update of content_origin, reference_url on public.songs
  for each row execute function private.song_public_domain_guard();

-- ===== IQ-018: inscrição de push =====
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua_hash text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := (select auth.uid()); v_owner uuid; v_same_browser boolean;
begin
  if v_actor is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  if p_endpoint !~ '^https://[^[:space:]]+$' or char_length(p_endpoint) not between 20 and 500 or char_length(p_p256dh) not between 20 and 200 or char_length(p_auth) not between 8 and 100 then
    raise exception 'inscrição inválida' using errcode = '22023';
  end if;
  -- Só serviços de push dos navegadores (evita POST do servidor para endereços arbitrários).
  if p_endpoint !~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]*push\.apple\.com|[a-z0-9.-]*\.notify\.windows\.com)/' then
    raise exception 'serviço de push não reconhecido' using errcode = '22023';
  end if;
  -- Mesmo navegador com outra conta (logout/login) reaproveita o endpoint: a troca de dono só vale com as MESMAS
  -- chaves do navegador. Quem só conhece o endereço não toma a inscrição de outra pessoa (SEC-007).
  select s.user_id, (s.p256dh = p_p256dh and s.auth_secret = p_auth) into v_owner, v_same_browser
    from public.push_subscriptions s where s.endpoint = p_endpoint;
  if v_owner is not null and v_owner <> v_actor and not v_same_browser then
    raise exception 'inscrição pertence a outra pessoa' using errcode = '42501';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_secret, user_agent_hash)
    values (v_actor, p_endpoint, p_p256dh, p_auth, left(p_ua_hash, 64))
    on conflict (endpoint) do update set user_id = v_actor, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret, user_agent_hash = excluded.user_agent_hash;
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- ===== IQ-037: restrição única só para escalas ativas =====
alter table public.event_lineup drop constraint event_lineup_church_id_session_id_ministry_membership_id_fu_key;
create unique index event_lineup_active_unique on public.event_lineup (church_id, session_id, ministry_membership_id, function)
  where status not in ('cancelled', 'declined', 'replaced');

-- ===== IQ-030: avisos de cancelamento e recusa de escala =====
create or replace function private.notify_lineup_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_event uuid; v_title text; v_session text; v_ministry uuid; v_leader uuid;
begin
  if tg_op <> 'UPDATE' or new.status = old.status or new.status not in ('cancelled', 'declined') then return new; end if;
  if old.status not in ('published', 'confirmed') then return new; end if;  -- rascunho cancelado não avisa ninguém
  select e.id, e.title, s.name into v_event, v_title, v_session
    from public.event_sessions s join public.events e on e.church_id = s.church_id and e.id = s.event_id
   where s.church_id = new.church_id and s.id = new.session_id;
  select mm.ministry_id, cm.user_id into v_ministry, v_user
    from public.ministry_memberships mm join public.church_memberships cm on cm.church_id = mm.church_id and cm.id = mm.membership_id
   where mm.church_id = new.church_id and mm.id = new.ministry_membership_id;
  if new.status = 'cancelled' and v_user is not null then
    perform private.notify(new.church_id, v_user, 'escala', 'Escala cancelada',
      format('Você não está mais escalado(a) em %s · %s (%s).', v_title, v_session, new.function), '/agenda/' || v_event, 'lineup-cancel:' || new.id);
  elsif new.status = 'declined' then
    for v_leader in
      select distinct cm.user_id from public.ministry_memberships lm
        join public.ministry_permissions mp on mp.church_id = lm.church_id and mp.ministry_membership_id = lm.id and mp.permission = 'manage_schedule'
        join public.church_memberships cm on cm.church_id = lm.church_id and cm.id = lm.membership_id and cm.status = 'active'
       where lm.church_id = new.church_id and lm.ministry_id = v_ministry and lm.active
    loop
      perform private.notify(new.church_id, v_leader, 'escala', 'Escala recusada',
        format('Uma pessoa não poderá servir em %s · %s (%s). Escale outra pessoa.', v_title, v_session, new.function), '/agenda/' || v_event, 'lineup-decline:' || new.id || ':' || v_leader);
    end loop;
  end if;
  return new;
end $$;
revoke all on function private.notify_lineup_changed() from public, anon, authenticated;
create trigger trg_lineup_notify_changed after update of status on public.event_lineup
  for each row execute function private.notify_lineup_changed();

-- ===== IQ-032: cobranças pendentes expiram =====
create or replace function private.expire_stale_charges() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  update public.pix_charges
     set status = 'expired'
   where status = 'pending'
     and ((provider = 'mercadopago' and expires_at is not null and expires_at < now() - interval '10 minutes')
          or (provider = 'mercadopago' and expires_at is null and created_at < now() - interval '2 days')
          -- Pela chave da igreja a confirmação é manual: 30 dias para a tesouraria conferir o extrato.
          or (provider = 'pix_key' and created_at < now() - interval '30 days'));
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function private.expire_stale_charges() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('igrejaqua-expire-charges', '23 * * * *', 'select private.expire_stale_charges()');
  else
    raise notice 'pg_cron indisponível: cobranças pendentes não expiram automaticamente.';
  end if;
end $$;
