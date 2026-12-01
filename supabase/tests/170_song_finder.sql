-- IGREJAQUA — testes SQL: Smart Song Finder (origem/direitos, fontes, importações, favoritos, coleções, isolamento)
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
 ('00000000-0000-0000-0000-000000f1d001','pastor@sf.test','{"full_name":"Pastor SF"}'),
 ('00000000-0000-0000-0000-000000f1d002','membro@sf.test','{"full_name":"Membro SF"}'),
 ('00000000-0000-0000-0000-000000f1d003','outro@sf.test','{"full_name":"Outro SF"}');

select tests.login('00000000-0000-0000-0000-000000f1d001','pastor@sf.test');
set role authenticated;
select public.create_church('Igreja SF','igreja-sf') as ch \gset
reset role;
insert into public.church_memberships (church_id, user_id, role, status) values (:'ch', '00000000-0000-0000-0000-000000f1d002', 'member', 'active');
select tests.login('00000000-0000-0000-0000-000000f1d003','outro@sf.test');
set role authenticated;
select public.create_church('Outra SF','outra-sf') as other \gset
reset role;

-- ===== Cadastro com origem, fonte e direitos =====
select tests.login('00000000-0000-0000-0000-000000f1d001','pastor@sf.test');
set role authenticated;
select tests.denied('sem declaração de direito não cadastra', format($q$select public.create_song(%L,'Sem direito','A','G','[G]la')$q$, :'ch'));
select tests.denied('compasso inválido', format($q$select public.create_song(%L,'X','A','G','[G]la', p_time_signature => '4/5', p_rights_confirmed => true)$q$, :'ch'));
select public.create_song(:'ch','Colada','Banda','G','[G]la', p_album => 'Ao Vivo', p_time_signature => '6/8', p_rights_confirmed => true,
  p_source_type => 'cifraclub', p_source_url => 'https://www.cifraclub.com.br/banda/colada/', p_attribution => 'Banda') as song_c \gset
select tests.denied('domínio público só pela Biblioteca aberta (IQ-017)', format($q$select public.create_song(%L,'Falso PD','A','G','[G]la', p_origin => 'public_domain')$q$, :'ch'));
select public.create_song(:'ch','Hino antigo','Autor','D','[D]la', p_reference_url => 'https://worshipcommons.org/songs/hino-antigo', p_origin => 'public_domain', p_source_type => 'library') as song_pd \gset
select tests.eq('música colada guarda quem declarou', (select count(*) from public.songs where id = :'song_c' and content_origin = 'user_provided' and rights_confirmed_by = '00000000-0000-0000-0000-000000f1d001' and album = 'Ao Vivo' and not redistribution_allowed), 1);
select tests.eq('compasso na versão', (select count(*) from public.song_versions where song_id = :'song_c' and time_signature = '6/8'), 1);
select tests.eq('fonte registrada como fornecida pela igreja', (select count(*) from public.song_sources where song_id = :'song_c' and source_type = 'cifraclub' and permission_status = 'user_provided'), 1);
select tests.eq('domínio público pode ser redistribuído', (select count(*) from public.songs where id = :'song_pd' and redistribution_allowed and rights_confirmed_at is null), 1);
select tests.denied('fonte só com https', format($q$select public.create_song(%L,'X','A','G','[G]la', p_rights_confirmed => true, p_source_url => 'http://x.com')$q$, :'ch'));
select tests.denied('redistribuição só para conteúdo próprio/domínio público', format($q$update public.songs set redistribution_allowed = true where id = %L$q$, :'song_c'));
reset role;

-- ===== Histórico de importações =====
select tests.login('00000000-0000-0000-0000-000000f1d001','pastor@sf.test');
set role authenticated;
insert into public.song_imports (church_id, user_id, submitted_url, source_type, import_status, error_code)
  values (:'ch', '00000000-0000-0000-0000-000000f1d001', 'https://www.cifraclub.com.br/banda/colada/', 'cifraclub', 'refused', 'not_authorized');
select tests.denied('não registra importação em nome de outra pessoa', format($q$insert into public.song_imports (church_id, user_id, query, source_type, import_status) values (%L, '00000000-0000-0000-0000-000000f1d002', 'x', 'manual', 'failed')$q$, :'ch'));
reset role;
select tests.login('00000000-0000-0000-0000-000000f1d002','membro@sf.test');
set role authenticated;
select tests.denied('membro sem repertório não registra importação', format($q$insert into public.song_imports (church_id, user_id, query, source_type, import_status) values (%L, '00000000-0000-0000-0000-000000f1d002', 'x', 'manual', 'failed')$q$, :'ch'));
select tests.eq('membro não lê importações dos outros', (select count(*) from public.song_imports where church_id = :'ch'), 0);
select tests.eq('membro lê as fontes das músicas', (select count(*) from public.song_sources where church_id = :'ch'), 2);

-- ===== Favoritos =====
insert into public.song_favorites (church_id, song_id, membership_id) values (:'ch', :'song_c', private.current_membership_id(:'ch'));
select tests.denied('favorito duplicado', format($q$insert into public.song_favorites (church_id, song_id, membership_id) values (%L, %L, private.current_membership_id(%L))$q$, :'ch', :'song_c', :'ch'));
select tests.denied('não cria coleção sem permissão de repertório', format($q$insert into public.song_collections (church_id, name) values (%L, 'Minha')$q$, :'ch'));
reset role;
select tests.login('00000000-0000-0000-0000-000000f1d001','pastor@sf.test');
set role authenticated;
select tests.eq('favoritos são pessoais', (select count(*) from public.song_favorites where church_id = :'ch'), 0);

-- ===== Coleções =====
insert into public.song_collections (church_id, name, description) values (:'ch', 'Natal', 'Cânticos de dezembro') returning id as coll \gset
insert into public.song_collection_items (church_id, collection_id, song_id, position) values (:'ch', :'coll', :'song_pd', 1);
select tests.denied('nome de coleção repetido', format($q$insert into public.song_collections (church_id, name) values (%L, 'natal')$q$, :'ch'));
reset role;
select tests.login('00000000-0000-0000-0000-000000f1d002','membro@sf.test');
set role authenticated;
select tests.eq('membro lê coleções', (select count(*) from public.song_collection_items where church_id = :'ch'), 1);
reset role;

-- ===== Isolamento entre igrejas =====
select tests.login('00000000-0000-0000-0000-000000f1d003','outro@sf.test');
set role authenticated;
select tests.eq('outra igreja não vê fontes', (select count(*) from public.song_sources where church_id = :'ch'), 0);
select tests.eq('outra igreja não vê coleções', (select count(*) from public.song_collections where church_id = :'ch'), 0);
select tests.denied('outra igreja não favorita música alheia', format($q$insert into public.song_favorites (church_id, song_id, membership_id) values (%L, %L, private.current_membership_id(%L))$q$, :'ch', :'song_c', :'other'));
select tests.denied('outra igreja não coloca música alheia em coleção', format($q$insert into public.song_collection_items (church_id, collection_id, song_id) values (%L, %L, %L)$q$, :'ch', :'coll', :'song_c'));
select tests.denied('outra igreja não cadastra música na igreja alheia', format($q$select public.create_song(%L,'Invasora','A','G','[G]la', p_rights_confirmed => true)$q$, :'ch'));
reset role;

\echo 'OK 170_song_finder'
