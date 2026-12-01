-- IGREJAQUA — testes SQL: confirmação em comunicados, visão geral de engajamento e registro de assistentes de IA
\set ON_ERROR_STOP on
create schema if not exists tests;
grant usage on schema tests to authenticated, anon, service_role;
create or replace function tests.login(p_uid uuid, p_email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_uid::text, false);
  perform set_config('request.jwt.claim.email', p_email, false);
end $$;
create or replace function tests.denied(p_label text, p_sql text) returns void language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    -- Só conta como negação erro de permissão (42501), regra/integridade (23xxx, P0xxx, 22xxx, 55000, 54000…).
    -- Erro do próprio SQL do teste (classe 42: tabela/coluna/função inexistente, sintaxe, tipo) é FALHA do teste.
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
 ('00000000-0000-0000-0000-000000e9e001','dono@eng.test','{"full_name":"Dono Eng"}'),
 ('00000000-0000-0000-0000-000000e9e002','m1@eng.test','{"full_name":"Membro Um"}'),
 ('00000000-0000-0000-0000-000000e9e003','m2@eng.test','{"full_name":"Membro Dois"}'),
 ('00000000-0000-0000-0000-000000e9e004','lider@eng.test','{"full_name":"Lider Louvor"}'),
 ('00000000-0000-0000-0000-000000e9e005','fora@eng.test','{"full_name":"De Fora"}');

select tests.login('00000000-0000-0000-0000-000000e9e001','dono@eng.test');
set role authenticated;
select public.create_church('Igreja Eng','igreja-eng') as ch \gset
reset role;
insert into public.church_memberships (church_id, user_id, role, status) values
  (:'ch', '00000000-0000-0000-0000-000000e9e002', 'member', 'active'),
  (:'ch', '00000000-0000-0000-0000-000000e9e003', 'member', 'active'),
  (:'ch', '00000000-0000-0000-0000-000000e9e004', 'member', 'active');
select tests.login('00000000-0000-0000-0000-000000e9e005','fora@eng.test');
set role authenticated;
select public.create_church('Outra Eng','outra-eng') as other \gset
reset role;

select tests.login('00000000-0000-0000-0000-000000e9e001','dono@eng.test');
set role authenticated;
insert into public.ministries (church_id, name, slug) values (:'ch','Louvor','louvor-eng') returning id as min \gset
insert into public.ministry_memberships (church_id, ministry_id, membership_id, role)
  select :'ch', :'min', id, 'coordinator' from public.church_memberships where church_id = :'ch' and user_id = '00000000-0000-0000-0000-000000e9e004' returning id as mm_lider \gset
insert into public.ministry_memberships (church_id, ministry_id, membership_id, role)
  select :'ch', :'min', id, 'member' from public.church_memberships where church_id = :'ch' and user_id = '00000000-0000-0000-0000-000000e9e002';
insert into public.ministry_permissions (church_id, ministry_id, ministry_membership_id, permission) values (:'ch', :'min', :'mm_lider', 'manage_content');
reset role;

-- Comunicados: igreja toda (pede confirmação), igreja toda (só aviso) e do ministério (pede confirmação).
select tests.login('00000000-0000-0000-0000-000000e9e001','dono@eng.test');
set role authenticated;
insert into public.announcements_and_devotionals (church_id, kind, title, body_md, audience, status, asks_response)
  values (:'ch', 'announcement', 'Retiro', 'Sábado', 'church', 'published', true) returning id as c_retiro \gset
insert into public.announcements_and_devotionals (church_id, kind, title, body_md, audience, status, asks_response)
  values (:'ch', 'announcement', 'Aviso', 'Só aviso', 'church', 'published', false) returning id as c_aviso \gset
reset role;
select tests.login('00000000-0000-0000-0000-000000e9e004','lider@eng.test');
set role authenticated;
insert into public.announcements_and_devotionals (church_id, kind, title, body_md, audience, ministry_id, status, asks_response)
  values (:'ch', 'announcement', 'Ensaio extra', 'Quinta', 'ministry', :'min', 'published', true) returning id as c_ensaio \gset
reset role;

-- Membro 1 vai ao retiro e ao ensaio; membro 2 não vai ao retiro.
select tests.login('00000000-0000-0000-0000-000000e9e002','m1@eng.test');
set role authenticated;
insert into public.content_responses (church_id, content_id, membership_id, response) values (:'ch', :'c_retiro', private.current_membership_id(:'ch'), 'going');
insert into public.content_responses (church_id, content_id, membership_id, response) values (:'ch', :'c_ensaio', private.current_membership_id(:'ch'), 'going');
select tests.denied('não responde a aviso que não pede confirmação', format($q$insert into public.content_responses (church_id, content_id, membership_id, response) values (%L, %L, private.current_membership_id(%L), 'going')$q$, :'ch', :'c_aviso', :'ch'));
reset role;
select tests.login('00000000-0000-0000-0000-000000e9e003','m2@eng.test');
set role authenticated;
insert into public.content_responses (church_id, content_id, membership_id, response) values (:'ch', :'c_retiro', private.current_membership_id(:'ch'), 'going');
insert into public.content_responses (church_id, content_id, membership_id, response) values (:'ch', :'c_retiro', private.current_membership_id(:'ch'), 'not_going')
  on conflict (church_id, content_id, membership_id) do update set church_id = excluded.church_id, content_id = excluded.content_id, membership_id = excluded.membership_id, response = excluded.response;
select tests.denied('não move a resposta para aviso sem confirmação', format($q$update public.content_responses set content_id = %L where church_id = %L and content_id = %L$q$, :'c_aviso', :'ch', :'c_retiro'));
select tests.denied('não responde por outra pessoa', format($q$insert into public.content_responses (church_id, content_id, membership_id, response) select %L, %L, id, 'going' from public.church_memberships where church_id = %L and user_id = '00000000-0000-0000-0000-000000e9e004'$q$, :'ch', :'c_retiro', :'ch'));
select tests.denied('não responde a comunicado de ministério que não é o seu', format($q$insert into public.content_responses (church_id, content_id, membership_id, response) values (%L, %L, private.current_membership_id(%L), 'going')$q$, :'ch', :'c_ensaio', :'ch'));
-- Membro vê totais, não nomes.
select tests.eq('membro vê só a própria resposta', (select count(*) from public.content_responses where church_id = :'ch'), 1);
select tests.eq('membro vê o total de quem vai', (select going from public.content_response_counts(:'ch', array[:'c_retiro']::uuid[])), 1);
select tests.eq('membro vê o total de quem não vai', (select not_going from public.content_response_counts(:'ch', array[:'c_retiro']::uuid[])), 1);
select tests.eq('resposta da pessoa vem junto', (select count(*) from public.content_response_counts(:'ch', array[:'c_retiro']::uuid[]) where my_response = 'not_going'), 1);
select tests.eq('totais só de comunicados que a pessoa lê', (select count(*) from public.content_response_counts(:'ch', array[:'c_ensaio']::uuid[])), 0);
select tests.denied('membro não vê a visão geral', format($q$select * from public.church_engagement_overview(%L)$q$, :'ch'));
reset role;

-- Líder do ministério vê os nomes do comunicado do ministério, não os da igreja toda.
select tests.login('00000000-0000-0000-0000-000000e9e004','lider@eng.test');
set role authenticated;
select tests.eq('líder vê quem respondeu ao comunicado do ministério', (select count(*) from public.content_responses where church_id = :'ch' and content_id = :'c_ensaio'), 1);
select tests.eq('líder não vê nomes do comunicado da igreja', (select count(*) from public.content_responses where church_id = :'ch' and content_id = :'c_retiro'), 0);
reset role;

-- Oração para a visão geral.
select tests.login('00000000-0000-0000-0000-000000e9e002','m1@eng.test');
set role authenticated;
select public.create_prayer_request(:'ch', 'Pela família', false, null) as pr1 \gset
reset role;
select tests.login('00000000-0000-0000-0000-000000e9e003','m2@eng.test');
set role authenticated;
insert into public.prayer_interactions (church_id, prayer_request_id, membership_id) values (:'ch', :'pr1', private.current_membership_id(:'ch'));
reset role;
select tests.login('00000000-0000-0000-0000-000000e9e004','lider@eng.test');
set role authenticated;
insert into public.prayer_interactions (church_id, prayer_request_id, membership_id) values (:'ch', :'pr1', private.current_membership_id(:'ch'));
reset role;

-- Dono vê o geral (e todos os nomes dos comunicados da igreja).
select tests.login('00000000-0000-0000-0000-000000e9e001','dono@eng.test');
set role authenticated;
select tests.eq('dono vê nomes do comunicado da igreja', (select count(*) from public.content_responses where church_id = :'ch' and content_id = :'c_retiro'), 2);
select tests.eq('visão geral: membros ativos', (select active_members from public.church_engagement_overview(:'ch')), 4);
select tests.eq('visão geral: comunicados', (select announcements from public.church_engagement_overview(:'ch')), 3);
select tests.eq('visão geral: pedem confirmação', (select asked_response from public.church_engagement_overview(:'ch')), 2);
select tests.eq('visão geral: vão', (select going from public.church_engagement_overview(:'ch')), 2);
select tests.eq('visão geral: não vão', (select not_going from public.church_engagement_overview(:'ch')), 1);
select tests.eq('visão geral: quem respondeu', (select responders from public.church_engagement_overview(:'ch')), 2);
select tests.eq('visão geral: pedidos abertos', (select prayers_open from public.church_engagement_overview(:'ch')), 1);
select tests.eq('visão geral: intercessores', (select intercessors from public.church_engagement_overview(:'ch')), 2);
reset role;

select tests.login('00000000-0000-0000-0000-000000e9e005','fora@eng.test');
set role authenticated;
select tests.denied('outra igreja não vê a visão geral', format($q$select * from public.church_engagement_overview(%L)$q$, :'ch'));
select tests.eq('outra igreja não vê totais', (select count(*) from public.content_response_counts(:'ch', array[:'c_retiro']::uuid[])), 0);
reset role;

-- ===== Assistentes de IA =====
select tests.login('00000000-0000-0000-0000-000000e9e001','dono@eng.test');
set role authenticated;
select tests.denied('IA desligada bloqueia', format($q$select public.ai_begin_assist_run(%L, 'bible_explain', 'bible-v1', null)$q$, :'ch'));
reset role;
update public.church_settings set ai_enabled = true, ai_data_sharing_consent_at = now() where church_id = :'ch';

select tests.login('00000000-0000-0000-0000-000000e9e001','dono@eng.test');
set role authenticated;
select public.ai_begin_assist_run(:'ch', 'pastoral_insights', 'insights-v1', repeat('a', 64)) as run_dono \gset
reset role;
set role service_role;
select public.ai_finish_run_server(:'run_dono', '00000000-0000-0000-0000-000000e9e001', 'generated', 'deepseek/deepseek-v4-flash', 100, 50, null, null);
reset role;
set role authenticated;
select tests.denied('tipo inválido', format($q$select public.ai_begin_assist_run(%L, 'schedule', 'x', null)$q$, :'ch'));
select tests.denied('digest inválido', format($q$select public.ai_begin_assist_run(%L, 'bible_explain', 'x', 'nao-hex')$q$, :'ch'));
reset role;
select tests.eq('execução registrada com modelo e tokens', (select count(*) from public.ai_generation_runs where id = :'run_dono' and status = 'generated' and response_token_count = 50 and raw_output is null), 1);

select tests.login('00000000-0000-0000-0000-000000e9e002','m1@eng.test');
set role authenticated;
select public.ai_begin_assist_run(:'ch', 'bible_explain', 'bible-v1', null);
select tests.denied('membro não usa rascunho de comunicado', format($q$select public.ai_begin_assist_run(%L, 'content_draft', 'x', null)$q$, :'ch'));
select tests.denied('membro não usa sugestões pastorais', format($q$select public.ai_begin_assist_run(%L, 'pastoral_insights', 'x', null)$q$, :'ch'));
reset role;
select tests.login('00000000-0000-0000-0000-000000e9e004','lider@eng.test');
set role authenticated;
select public.ai_begin_assist_run(:'ch', 'content_draft', 'content-v1', null);
reset role;
select tests.login('00000000-0000-0000-0000-000000e9e005','fora@eng.test');
set role authenticated;
select tests.denied('quem é de fora não usa a IA da igreja', format($q$select public.ai_begin_assist_run(%L, 'bible_explain', 'x', null)$q$, :'ch'));
reset role;

\echo 'OK 160_engagement_ai_assist'

-- ===== Visibilidade do membro comum (20261129000300) =====
insert into public.ministries (church_id, name, slug) values (:'ch','Diaconia','diaconia-eng') returning id as min2 \gset
select tests.login('00000000-0000-0000-0000-000000e9e003','m2@eng.test');
set role authenticated;
select tests.eq('membro sem ministério não vê integrantes de ministério', (select count(*) from public.ministry_memberships where church_id = :'ch'), 0);
select tests.eq('mas lê o nome dos ministérios (rótulos de comunicados e agenda)', (select count(*) from public.ministries where church_id = :'ch'), 2);
reset role;
select tests.login('00000000-0000-0000-0000-000000e9e002','m1@eng.test');
set role authenticated;
select tests.eq('integrante vê só o próprio ministério e os colegas', (select count(*) from public.ministry_memberships where church_id = :'ch' and ministry_id = :'min'), 2);
reset role;
select tests.login('00000000-0000-0000-0000-000000e9e001','dono@eng.test');
set role authenticated;
select tests.eq('administração vê todos os integrantes', (select count(*) from public.ministry_memberships where church_id = :'ch'), 2);
reset role;

\echo 'OK visibilidade'

-- ===== Cifra com IA (20261130000100) =====
select tests.login('00000000-0000-0000-0000-000000e9e002','m1@eng.test');
set role authenticated;
select tests.denied('membro sem manage_repertoire não gera cifra', format($q$select public.ai_begin_assist_run(%L, 'chord_draft', 'chord-draft-v1', null)$q$, :'ch'));
reset role;
select tests.login('00000000-0000-0000-0000-000000e9e001','dono@eng.test');
set role authenticated;
select public.ai_begin_assist_run(:'ch', 'chord_draft', 'chord-draft-v1', null);
reset role;
\echo 'OK cifra com IA'
