-- IGREJAQUA — testes de regressão do endurecimento (migration 20261201000100; auditoria IQ-xxx).
-- Cada bloco reproduz o ataque achado na auditoria e prova que agora é negado, sem quebrar o uso legítimo.
\set ON_ERROR_STOP on
create schema if not exists tests;
grant usage on schema tests to authenticated, anon, service_role;
create or replace function tests.login(p_uid uuid, p_email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_uid::text, false);
  perform set_config('request.jwt.claim.email', p_email, false);
  perform set_config('request.jwt.claim.aal', 'aal2', false);
end $$;
create or replace function tests.denied(p_label text, p_sql text) returns void language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    if v_state like '42%' and v_state <> '42501' then
      raise exception 'FALHA [%]: SQL do teste inválido (SQLSTATE %): %', p_label, v_state, v_msg;
    end if;
    return;
  end;
  raise exception 'FALHA [%]: deveria ter sido negado', p_label;
end $$;
create or replace function tests.eq(p_label text, p_actual bigint, p_expected bigint) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then raise exception 'FALHA [%]: esperado %, obtido %', p_label, p_expected, p_actual; end if;
end $$;
grant execute on all functions in schema tests to authenticated, anon, service_role;

insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000f801','admin@sh.test','{"full_name":"Admin SH"}'),
 ('00000000-0000-0000-0000-00000000f802','gestor@sh.test','{"full_name":"Gestor de Integrantes"}'),
 ('00000000-0000-0000-0000-00000000f803','coord@sh.test','{"full_name":"Coordenador"}'),
 ('00000000-0000-0000-0000-00000000f804','membro@sh.test','{"full_name":"Membro SH"}');

select tests.login('00000000-0000-0000-0000-00000000f801','admin@sh.test');
set role authenticated;
select public.create_church('Igreja SH','igreja-sh') as ch \gset
reset role;
insert into public.church_memberships (church_id, user_id, role, status) values
  (:'ch','00000000-0000-0000-0000-00000000f802','member','active'),
  (:'ch','00000000-0000-0000-0000-00000000f803','member','active'),
  (:'ch','00000000-0000-0000-0000-00000000f804','member','active');
select id as m_gestor from public.church_memberships where church_id = :'ch' and user_id = '00000000-0000-0000-0000-00000000f802' \gset
select id as m_coord from public.church_memberships where church_id = :'ch' and user_id = '00000000-0000-0000-0000-00000000f803' \gset
select id as m_membro from public.church_memberships where church_id = :'ch' and user_id = '00000000-0000-0000-0000-00000000f804' \gset

select tests.login('00000000-0000-0000-0000-00000000f801','admin@sh.test');
set role authenticated;
insert into public.ministries (church_id, name, slug) values (:'ch','Louvor SH','louvor-sh') returning id as min \gset
insert into public.ministry_memberships (church_id, ministry_id, membership_id, role) values (:'ch', :'min', :'m_gestor', 'member') returning id as mm_gestor \gset
insert into public.ministry_memberships (church_id, ministry_id, membership_id, role) values (:'ch', :'min', :'m_coord', 'coordinator') returning id as mm_coord \gset
insert into public.ministry_memberships (church_id, ministry_id, membership_id, role) values (:'ch', :'min', :'m_membro', 'member') returning id as mm_membro \gset
insert into public.ministry_permissions (church_id, ministry_id, ministry_membership_id, permission) values (:'ch', :'min', :'mm_gestor', 'manage_members');
insert into public.ministry_permissions (church_id, ministry_id, ministry_membership_id, permission)
  select :'ch', :'min', :'mm_coord', p from unnest(array['manage_ministry','manage_schedule','publish_schedule','manage_repertoire','manage_content']::public.ministry_permission[]) p;
reset role;

-- ===== IQ-001: trocar o dono do vínculo para herdar permissões =====
select tests.login('00000000-0000-0000-0000-00000000f802','gestor@sh.test');
set role authenticated;
select tests.denied('gestor não troca o dono do vínculo do coordenador', format($q$update public.ministry_memberships set membership_id = %L where id = %L$q$, :'m_gestor', :'mm_coord'));
select tests.denied('gestor não move vínculo para outro ministério/igreja', format($q$update public.ministry_memberships set ministry_id = gen_random_uuid() where id = %L$q$, :'mm_membro'));
update public.ministry_memberships set instruments = '{violão}', voice_part = 'tenor' where id = :'mm_membro';
select tests.eq('gestor ainda edita instrumentos e voz', (select count(*) from public.ministry_memberships where id = :'mm_membro' and voice_part = 'tenor'), 1);
select tests.eq('gestor continua sem publicar escala', (select count(*) from public.ministry_permissions mp join public.ministry_memberships mm on mm.id = mp.ministry_membership_id where mm.membership_id = :'m_gestor' and mp.permission = 'publish_schedule'), 0);
reset role;
select tests.eq('alteração do vínculo fica na auditoria', (select count(*) from public.audit_logs where church_id = :'ch' and entity_table = 'ministry_memberships' and action = 'update'), 1);

-- ===== IQ-002: administração só com o segundo fator =====
select tests.login('00000000-0000-0000-0000-00000000f801','admin@sh.test');
select set_config('request.jwt.claim.aal', 'aal1', false);
set role authenticated;
select tests.denied('admin sem 2º fator não cadastra chave Pix', format($q$insert into public.church_pix_keys (church_id, key_type, pix_key, recipient_name, recipient_city) values (%L,'email','golpe@golpe.com','GOLPE','SP')$q$, :'ch'));
select tests.denied('admin sem 2º fator não promove ninguém', format($q$do $d$ begin update public.church_memberships set role = 'admin' where id = %L; if not found then raise exception 'negado' using errcode = '42501'; end if; end $d$$q$, :'m_membro'));
select tests.eq('admin sem 2º fator não lê o financeiro', (select count(*) from public.finance_categories where church_id = :'ch'), 0);
reset role;
select set_config('request.jwt.claim.aal', 'aal2', false);
set role authenticated;
insert into public.church_pix_keys (church_id, key_type, pix_key, recipient_name, recipient_city) values (:'ch','email','tesouraria@sh.org','IGREJA SH','SAO PAULO');
select tests.eq('com o 2º fator a administração opera', (select count(*) from public.church_pix_keys where church_id = :'ch'), 1);
-- IQ-021: colunas fora do formulário não são graváveis
select tests.denied('admin não muda o status da igreja pela API', format($q$update public.churches set status = 'suspended' where id = %L$q$, :'ch'));
select tests.denied('admin não muda created_by da igreja', format($q$update public.churches set created_by = null where id = %L$q$, :'ch'));
update public.churches set name = 'Igreja SH Renomeada' where id = :'ch';
select tests.denied('admin não muda joined_at de vínculo', format($q$update public.church_memberships set joined_at = now() where id = %L$q$, :'m_membro'));
reset role;
select tests.login('00000000-0000-0000-0000-00000000f804','membro@sh.test');
set role authenticated;
select tests.denied('usuário não apaga o próprio perfil por coluna', $q$update public.profiles set deleted_at = now() where id = '00000000-0000-0000-0000-00000000f804'$q$);
update public.profiles set display_name = 'Membro' where id = '00000000-0000-0000-0000-00000000f804';
reset role;

-- ===== IQ-015: limite de cobranças Pix direto pela API =====
select tests.login('00000000-0000-0000-0000-00000000f804','membro@sh.test');
set role authenticated;
insert into public.pix_charges (church_id, membership_id, purpose, amount_cents) select :'ch', :'m_membro', 'oferta', 1000 from generate_series(1, 20);
select tests.denied('21ª cobrança na mesma hora é recusada', format($q$insert into public.pix_charges (church_id, membership_id, purpose, amount_cents) values (%L, %L, 'oferta', 1000)$q$, :'ch', :'m_membro'));
reset role;

-- ===== IQ-032: cobranças pendentes expiram =====
update public.pix_charges set provider = 'pix_key', created_at = now() - interval '31 days' where id in (select id from public.pix_charges where church_id = :'ch' limit 2);
select tests.eq('expira só as pendentes antigas', private.expire_stale_charges(), 2);
select tests.eq('ficam expiradas', (select count(*) from public.pix_charges where church_id = :'ch' and status = 'expired'), 2);

-- ===== IQ-037 e IQ-030: escala cancelada avisa e permite reescalar =====
select tests.login('00000000-0000-0000-0000-00000000f803','coord@sh.test');
set role authenticated;
insert into public.events (church_id, title, kind, status, starts_at, ends_at, created_by)
  values (:'ch','Culto SH','service','scheduled','2027-05-02 09:00-03','2027-05-02 12:00-03','00000000-0000-0000-0000-00000000f803') returning id as ev \gset
insert into public.event_sessions (church_id, event_id, name, starts_at, ends_at, ministry_id) values
  (:'ch', :'ev', 'Culto', '2027-05-02 09:00-03','2027-05-02 12:00-03', :'min') returning id as s \gset
insert into public.event_lineup (church_id, session_id, ministry_id, ministry_membership_id, function, created_by)
  values (:'ch', :'s', :'min', :'mm_membro', 'voz', '00000000-0000-0000-0000-00000000f803') returning id as l \gset
update public.event_lineup set status = 'published' where id = :'l';
update public.event_lineup set status = 'cancelled' where id = :'l';
insert into public.event_lineup (church_id, session_id, ministry_id, ministry_membership_id, function, created_by)
  values (:'ch', :'s', :'min', :'mm_membro', 'voz', '00000000-0000-0000-0000-00000000f803') returning id as l2 \gset
select tests.denied('não duplica escala ativa', format($q$insert into public.event_lineup (church_id, session_id, ministry_id, ministry_membership_id, function, created_by) values (%L,%L,%L,%L,'voz','00000000-0000-0000-0000-00000000f803')$q$, :'ch', :'s', :'min', :'mm_membro'));
reset role;
select tests.eq('pessoa avisada do cancelamento', (select count(*) from public.notifications where church_id = :'ch' and user_id = '00000000-0000-0000-0000-00000000f804' and title = 'Escala cancelada'), 1);

-- ===== IQ-019: igreja suspensa não aceita escrita de líder de ministério =====
update public.churches set status = 'suspended' where id = :'ch';
select tests.login('00000000-0000-0000-0000-00000000f803','coord@sh.test');
set role authenticated;
select tests.denied('coordenador não grava em igreja suspensa', format($q$select public.create_song(%L,'Em suspensão','A','G','[G]la', p_rights_confirmed => true)$q$, :'ch'));
reset role;
update public.churches set status = 'active' where id = :'ch';

-- ===== IQ-014: cota de IA por pessoa =====
update public.church_settings set ai_enabled = true, ai_data_sharing_consent_at = now() where church_id = :'ch';
select tests.login('00000000-0000-0000-0000-00000000f804','membro@sh.test');
set role authenticated;
select count(public.ai_begin_assist_run(:'ch', 'bible_explain', 'bible-v1', null)) from generate_series(1, 60);
select tests.denied('61ª execução da mesma pessoa no dia é recusada', format($q$select public.ai_begin_assist_run(%L, 'bible_explain', 'bible-v1', null)$q$, :'ch'));
reset role;
select tests.login('00000000-0000-0000-0000-00000000f801','admin@sh.test');
set role authenticated;
select tests.eq('a administração ainda usa a IA', (select count(*) from (select public.ai_begin_assist_run(:'ch', 'pastoral_insights', 'insights-v1', null)) x), 1);
reset role;

\echo 'OK 180_security_hardening'
