# 03 — Auditoria de Banco de Dados e Supabase (AGENT 02)

Data: 2026-11-30 · Escopo: somente leitura · Produção: projeto Supabase `edduufmfnxyjexenttlq` (PostgreSQL 17.12) · Repositório: `supabase/migrations/` (31 arquivos) e `src/`.

## 1. Resumo

- **Schema de produção = schema das migrations.** Fiz um "dump canônico" de colunas, constraints, índices, funções (corpo, `SECURITY DEFINER`, volatilidade, `search_path`, ACL), policies, triggers, flags de RLS, ACL de tabela e de coluna, enums e ACL de schema, nos schemas `public` e `private`. Comparei produção com um banco local montado só com as migrations e os privilégios padrão do Supabase. Das 1.383 linhas, **apenas 3 diferem**. Uma delas é divergência real: `churches_slug_check` em produção usa o operador `citext ~ citext`, que não diferencia maiúsculas de minúsculas (DB-005). As outras duas são equivalentes: a ACL do schema `public` e o qualificador de schema do `gin_trgm_ops`.
- As 52 tabelas de `public` têm RLS ligada (sem FORCE). Nenhuma view existe. Todas as 80 funções de `public`/`private` têm `search_path=''`. `anon` não tem grant em nenhuma tabela nem EXECUTE em nenhuma RPC. Os 25 RPCs `SECURITY DEFINER` executáveis por `authenticated` têm checagem de autorização no corpo.
- Não há achado CRITICAL nem HIGH. Os principais pontos são estes:
  - Permissões de ministério continuam valendo em igreja suspensa (DB-001).
  - O custo das policies cresce linearmente: chamadas a funções por linha deixaram uma consulta cerca de 28 vezes mais lenta com 20 mil linhas (DB-002).
  - As versões das migrations em produção não batem com os arquivos (DB-003).
  - Uma consulta do painel ordena a tabela embutida, e não as linhas principais (DB-004).
- Volume em produção: piloto, com 1 igreja, 3 vínculos ativos e menos de 30 linhas por tabela. Estatísticas de "índice não usado" não têm valor nesse volume.
- Integridade (contagens em produção): **0 órfãos ou inconsistências** nas 12 verificações feitas (seção 6).

**Contagem por severidade:** CRITICAL 0 · HIGH 0 · MEDIUM 4 · LOW 12 · INFO 7.

## 2. Metodologia

**Banco local descartável** (PG 16 em `/tmp`, porta 54329, usuário `pgtest`):
- `iq_db_audit`: `supabase/tests/00_supabase_shim.sql` mais as 31 migrations em ordem, todas aplicadas sem erro.
- `iq_db_audit_dp`: o mesmo, com `01_supabase_default_privileges.sql` antes das migrations, para reproduzir os privilégios padrão do Supabase.
- Os bancos `iq_test` e `iq_e2e` não foram tocados. O teste de idempotência rodou numa cópia que depois foi descartada e recriada.

**Script de comparação** (`/tmp/dbaudit/canon.sql`): uma CTE gera uma linha por objeto (`COL`, `CON` via `pg_get_constraintdef`, `IDX` via `pg_indexes`, `FN` com md5 do `prosrc`, mais `secdef`, `provolatile`, `proconfig` e `proacl`, `POL` via `pg_policies`, `TRG` via `pg_get_triggerdef`, `RLS` via `relrowsecurity`, `relforcerowsecurity` e `relacl`, `COLACL` via `attacl`, `ENUM`, `NSP`). Antes do md5 por linha, `arwdDxtm` vira `arwdDxt` (o privilégio MAINTAIN só existe no PG17) e `pgtest` vira `postgres`. A mesma consulta rodou em produção via `mcp__Supabase__execute_sql` e localmente, e o resultado foi comparado com `diff`.

**Produção, somente metadados e contagens:**
- `list_migrations` e `supabase_migrations.schema_migrations` (md5 dos `statements`).
- `pg_extension`, `pg_stat_user_tables`, `pg_stat_user_indexes`, `pg_default_acl`, `pg_roles.rolconfig`, `cron.job` e contagens de `cron.job_run_details`.
- `get_advisors` de segurança e de performance.
- Contagens de órfãos e inconsistências (seção 6). Nenhuma linha com dado pessoal foi lida.

**Código:**
- Busca por `.from("…")` e `.rpc("…")` em `src/`.
- Script Python (`/tmp/dbaudit/colcheck.py`) que confere colunas usadas em `.select/.eq/.order/...` contra `information_schema.columns`.
- Comparação dos `z.enum` com os enums do banco.
- Geração da URL do `postgrest-js` instalado.

**Testes de comportamento locais**, sempre em transação com `ROLLBACK`:
- `/tmp/dbaudit/t1.sql`: igreja suspensa.
- `/tmp/dbaudit/t2.sql`: custo de RLS com 20 mil linhas.
- Exclusão de usuário em `auth.users`.

## 3. Inventário de tabelas (schema `public`)

| Tabela | RLS | Nº policies | Usada no código |
|---|---|---|---|
| ai_generation_runs | sim | 1 | sim |
| announcements_and_devotionals | sim | 4 | sim |
| attendance_records | sim | 3 | sim |
| audit_logs | sim | 1 | não (só gravada por trigger; nenhuma leitura no app) |
| cell_groups | sim | 4 | sim |
| cell_meeting_attendance | sim | 3 | sim |
| cell_meetings | sim | 4 | sim |
| cell_members | sim | 4 | sim |
| church_invitations | sim | 4 | sim |
| church_join_links | sim | 1 | sim |
| church_memberships | sim | 2 | sim |
| church_mercadopago_accounts | sim | 1 (FOR ALL `false`) | sim (service role) |
| church_pix_keys | sim | 4 | sim |
| church_settings | sim | 2 | sim |
| churches | sim | 2 | sim |
| consent_records | sim | 2 | sim |
| content_responses | sim | 4 | sim |
| contributions | sim | 4 | **não** (DB-014) |
| data_subject_requests | sim | 3 | sim |
| event_lineup | sim | 5 | sim |
| event_rsvps | sim | 4 | sim |
| event_sessions | sim | 4 | sim |
| event_setlist | sim | 4 | sim |
| events | sim | 4 | sim |
| families | sim | 4 | sim |
| family_members | sim | 4 | sim |
| finance_categories | sim | 3 | sim |
| finance_entries | sim | 3 | sim |
| idempotency_keys | sim | 0 | **não** (só a retenção apaga; DB-014) |
| ministries | sim | 4 | sim |
| ministry_memberships | sim | 4 | sim |
| ministry_permissions | sim | 3 | sim |
| notification_deliveries | sim | 1 | sim (via RPC `claim_/complete_notification_delivery`) |
| notification_preferences | sim | 4 | sim |
| notifications | sim | 3 | sim |
| pix_charges | sim | 2 | sim |
| prayer_interactions | sim | 3 | sim |
| prayer_request_authors | sim | 1 | sim |
| prayer_requests | sim | 1 | sim |
| profiles | sim | 2 | sim |
| push_subscriptions | sim | 4 | sim (via RPC `save_/remove_/drop_push_subscription`) |
| rate_limit_buckets | sim | 0 | sim (via RPC `rate_limit_hit`, service role) |
| song_collection_items | sim | 2 | sim |
| song_collections | sim | 2 | sim |
| song_favorites | sim | 3 | sim |
| song_imports | sim | 2 | sim |
| song_sources | sim | 2 | sim |
| song_versions | sim | 4 | sim |
| songs | sim | 4 | sim |
| unavailabilities | sim | 4 | sim |
| visit_followups | sim | 3 | sim |
| visitors | sim | 4 | sim |

As 38 funções de `public` são todas chamadas pelo código, nenhuma RPC está sem uso. As extensões em produção são `pgcrypto`, `citext`, `btree_gist`, `pg_trgm`, `uuid-ossp` e `pg_stat_statements`, todas no schema `extensions`, mais `pg_cron` e `supabase_vault`.

## 4. Achados

### DB-001 — Permissões de ministério ignoram o status da igreja (igreja suspensa continua gravável)
- **Categoria:** RLS / autorização · **Severidade:** MEDIUM · **Status:** COMPROVADO
- **Objeto:** `private.has_ministry_permission`, `private.has_any_ministry_permission`, `private.current_membership_id`, `private.is_ministry_member`, `private.is_cell_*` e `private.is_family_member` (migrations `20261126000100`/`000300`/`001800`).
- **Descrição:** `has_church_role` e `is_active_member` exigem `churches.status = 'active'`. Já o caminho não-admin de `has_*_ministry_permission` só passa por `current_membership_id`, que checa `church_memberships.status` e ignora `churches.status`. As policies de escrita de `songs`, `song_versions`, `events`, `event_sessions`, `event_setlist`, `event_lineup`, `visitors`, `ministry_memberships`, `ministry_permissions` e outras usam apenas essas funções.
- **Evidência** (banco local, `/tmp/dbaudit/t1.sql`): igreja com `status='suspended'`, membro comum com `manage_repertoire` e `manage_schedule`:
  ```
   is_active_member | has_perm_em_igreja_suspensa
   f                | t
  INSERT 0 1   (songs)   /  INSERT 0 1 (events)
   songs_gravadas | events_gravados | status_igreja
   1              | 1               | suspended
  ```
- **Como reproduzir:** criar uma igreja, dar a um membro uma `ministry_permission`, fazer `update churches set status='suspended'`, entrar como esse membro com `set role authenticated` e executar `insert into songs …` ou `insert into events …`.
- **Impacto:** suspender ou arquivar uma igreja (por inadimplência ou encerramento) não bloqueia escrita de líderes de ministério. O admin fica bloqueado; o líder não. Também gera notificações. Hoje nenhum fluxo do app suspende igrejas, então a suspensão só aconteceria por operação manual.
- **Causa provável:** a checagem de status da igreja foi colocada só em `has_church_role` e `is_active_member`.
- **Recomendação:** criar uma migration nova que inclua `join public.churches c on c.id = m.church_id and c.status = 'active'` em `current_membership_id`, ou exigir `private.is_active_member(p_church)` dentro de `has_*_ministry_permission`, e escrever um teste pgTAP de igreja suspensa.
- **Dependências:** DB-009 (mesma família de funções).

### DB-002 — Custo de RLS por linha e falta de índices em listagens e no agendador
- **Categoria:** Performance · **Severidade:** MEDIUM · **Status:** COMPROVADO (local); impacto em produção é HIPÓTESE (volume atual pequeno)
- **Objeto:**
  - Policies `songs_select`, `content_select` e semelhantes, que chamam funções `SECURITY DEFINER STABLE` com argumento por linha.
  - `announcements_and_devotionals`, que só tem os índices `pkey` e `(church_id,id)`.
  - `private.publish_due_content(null)`, executado pelo `pg_cron` a cada minuto.
- **Descrição:** funções `SECURITY DEFINER` não são "inlinadas" pelo planner. Como o argumento vem da linha (`church_id`), elas rodam uma vez por linha lida. Além disso, `announcements_and_devotionals` não tem índice para `church_id + status/deleted_at + published_at`, nem para `status='scheduled' and publish_at <= now()`. O job `igrejaqua-publish-due-content` (`* * * * *`) varre a tabela inteira de todos os tenants a cada minuto.
- **Evidência** (`/tmp/dbaudit/t2.sql`, 20 mil músicas e 20 mil comunicados numa igreja):
  ```
  -- como authenticated (com RLS)
  Seq Scan on songs ... Filter: ... private.is_active_member(church_id) AND (... OR private.has_any_ministry_permission(...))
  Execution Time: 132.694 ms
  Seq Scan on announcements_and_devotionals ... Execution Time: 130.045 ms
  -- mesma consulta como superusuário (sem RLS)
  Execution Time: 4.733 ms
  ```
  Em produção: `cron.job` = `igrejaqua-publish-due-content | * * * * * | select private.publish_due_content(null)`, com 4.264 execuções em 3 dias.
- **Como reproduzir:** rodar `/tmp/dbaudit/t2.sql` no banco local.
- **Impacto:** a latência cresce linearmente com o tamanho do tenant. Com muitas igrejas, a varredura por minuto e as listagens ficam caras, e o `statement_timeout` de `authenticated` em produção é de 8 s.
- **Causa provável:** policies escritas para correção, não para custo. Os índices foram criados só para a chave composta.
- **Recomendação:**
  - Para a função que só depende da igreja, usar o padrão `(select private.is_active_member(church_id))` não ajuda, porque o argumento vem da linha. Melhor é filtrar sempre por `church_id` no código, o que já acontece, e reduzir o predicado por linha: por exemplo, avaliar `is_active_member` uma vez via `church_id = any(private.my_active_church_ids())` com resultado em initplan.
  - Criar o índice `announcements_and_devotionals (church_id, published_at desc) where deleted_at is null`.
  - Criar o índice parcial `(publish_at) where status='scheduled' and deleted_at is null`.
- **Dependências:** DB-012.

### DB-003 — Versões das migrations em produção diferentes dos arquivos; 7 textos divergentes
- **Categoria:** Migrations / processo · **Severidade:** MEDIUM · **Status:** COMPROVADO
- **Objeto:** `supabase_migrations.schema_migrations` × `supabase/migrations/*.sql`.
- **Descrição:**
  - Os 31 nomes batem, mas **nenhuma versão bate**. Exemplo: o arquivo local é `20261126000100_extensions_enums_helpers` e o registro em produção é `20261127171414 extensions_enums_helpers`. As migrations foram aplicadas via MCP (`apply_migration`), que gera timestamp próprio.
  - Comparação por md5 do texto: as migrations 1–24 são idênticas byte a byte. As 25–27 (`song_reference_url`, `church_payment_methods`, `contribution_finance_entries`) diferem só pela quebra de linha final. As 28–31 (`engagement_and_ai_assist`, `member_visibility`, `ai_chord_draft`, `song_finder`) foram aplicadas com outro texto: em `member_visibility`, produção tem 1.639 caracteres e o arquivo tem 2.323, sem os comentários.
  - O catálogo resultante é idêntico (seção 1). Não existe `supabase/config.toml`.
- **Evidência:** `list_migrations` mostra `{"version":"20261127171414","name":"extensions_enums_helpers"} … {"version":"20261130143733","name":"song_finder"}`. Os md5 de produção, como `d60ace82…` para a 1ª, batem com `md5sum` do arquivo local. Para `song_finder`, produção tem `c3a35ec0…` (12.004 chars) e o arquivo local tem `0c1ea49c…` (13.747 chars).
- **Como reproduzir:** `select version,name,md5(array_to_string(statements,E'\n')) from supabase_migrations.schema_migrations` e comparar com `md5sum supabase/migrations/*.sql`.
- **Impacto:** `supabase db push` e `supabase migration list` tratariam as 31 migrations locais como pendentes e as 31 remotas como desconhecidas. Isso bloqueia o fluxo da CLI e, se forçado, reaplicaria migrations não idempotentes (DB-006). A rastreabilidade do que foi executado de fato depende de comparação manual.
- **Causa provável:** aplicação via MCP com timestamps automáticos e texto editado (sem comentários) no momento da aplicação.
- **Recomendação:** padronizar um único caminho. Uma opção é `supabase migration repair` para alinhar as versões; a outra é registrar formalmente que o MCP é o canal e passar a aplicar exatamente o texto do arquivo, com o mesmo nome e versão. Manter este dump canônico como verificação de deriva no CI.
- **Dependências:** DB-006.

### DB-004 — "Minhas próximas escalas" ordena a tabela embutida, não as escalas; `limit(10)` vira arbitrário
- **Categoria:** Consulta ineficiente/incorreta (código × banco) · **Severidade:** MEDIUM · **Status:** COMPROVADO
- **Arquivo:** `src/modules/events/queries.ts:38` (`listMyUpcomingLineup`), usado em `src/app/(app)/dashboard/page.tsx:27`/`86`.
- **Descrição:** `.order("starts_at", { referencedTable: "event_sessions" })` gera `event_sessions.order=starts_at.asc`. Para o PostgREST, isso ordena apenas o recurso embutido, que aqui é um objeto único. As linhas de `event_lineup` voltam sem ordem definida e o `limit(10)` corta um conjunto arbitrário. O painel exibe na ordem recebida, sem reordenar.
- **Evidência:** URL gerada pelo `@supabase/postgrest-js` instalado:
  ```
  http://x/event_lineup?select=id%2Cevent_sessions%21inner%28starts_at%29&event_sessions.order=starts_at.asc&limit=10
  ```
- **Como reproduzir:** `node /tmp/dbaudit/ord.mjs`.
- **Impacto:** o painel pode mostrar escalas fora da ordem cronológica e, com mais de 10 escalas futuras, omitir a mais próxima.
- **Recomendação:** ordenar a tabela principal pela relação, com `.order("event_sessions(starts_at)")` (PostgREST ≥ 11), ou ordenar em memória após a consulta. Cobrir com teste.
- **Dependências:** nenhuma.

### DB-005 — `churches_slug_check` diverge entre produção (case-insensitive) e migrations (case-sensitive)
- **Categoria:** Divergência de schema · **Severidade:** LOW · **Status:** COMPROVADO
- **Objeto:** constraint `public.churches.churches_slug_check` (migration `20261126000200`).
- **Descrição:** a coluna `slug` é `extensions.citext`. Em produção, a migration rodou com `extensions` no `search_path`, então o CHECK foi gravado como `slug ~ '…'::citext`, e o operador `citext ~` não diferencia maiúsculas. Localmente, a mesma migration gera `(slug)::text ~ '…'::text`, que diferencia.
- **Evidência:**
  ```
  produção: CHECK ((slug ~ '^[a-z0-9](?:[a-z0-9-]{1,48})[a-z0-9]$'::citext))
  local:    CHECK (((slug)::text ~ '^[a-z0-9](?:[a-z0-9-]{1,48})[a-z0-9]$'::text))
  produção: select 'Igreja-A'::extensions.citext ~ '^[a-z0-9]…$'::extensions.citext  → true
  ```
  Contagem em produção: `slugs_com_maiuscula = 0`.
- **Impacto:** em produção, um admin pode gravar slug com maiúsculas via `update churches set slug=…`, que tem grant de coluna para `authenticated`, sem que o banco rejeite. `create_church` aplica `lower()` e o Zod também, então o risco é baixo. O efeito maior é que os testes locais não refletem produção. O mesmo fenômeno explica a diferença textual equivalente de `songs_title_trgm_idx` (`gin_trgm_ops` contra `extensions.gin_trgm_ops`).
- **Causa provável:** `search_path` diferente na sessão que aplicou a migration.
- **Recomendação:** criar uma migration nova recriando o CHECK com cast explícito (`slug::text ~ '…'`), e incluir `set search_path` fixo no início de cada migration ou no shim de teste.
- **Dependências:** DB-003.

### DB-006 — Migrations não idempotentes; uma depende de nome de constraint gerado automaticamente
- **Categoria:** Migrations · **Severidade:** LOW · **Status:** COMPROVADO
- **Objeto:** 17 das 31 migrations, por exemplo `20261126000200` (`create table` sem `if not exists`) e `20261129000100_contribution_finance_entries.sql:16`, que remove `finance_entries_check`, nome gerado pelo Postgres.
- **Evidência** (reaplicação sobre banco já migrado):
  ```
  20261126000200_identity_tenancy.sql:13: ERROR: relation "profiles" already exists
  20261129000100_contribution_finance_entries.sql:16: ERROR: constraint "finance_entries_check" of relation "finance_entries" does not exist
  20261130000200_song_finder.sql:11: ERROR: type "song_content_origin" already exists
  ```
  Efeito colateral observado: na reaplicação parcial, `20261126000700_song_creation_fn.sql` (`create or replace`) recriou o overload antigo de `create_song` com 6 argumentos.
- **Impacto:** reaplicar migrations por engano (ver DB-003) deixa o banco em estado parcial. O nome automático `finance_entries_check` muda conforme a ordem das constraints.
- **Recomendação:** nomear explicitamente toda constraint e usar `drop … if exists` e `create … if not exists` onde fizer sentido. Não reaplicar migrations fora do controle de versões.
- **Dependências:** DB-003.

### DB-007 — FKs para `profiles` sem `ON DELETE`: exclusão de usuário no Auth falha
- **Categoria:** Integridade referencial / LGPD · **Severidade:** LOW · **Status:** COMPROVADO
- **Objeto:** `profiles.id → auth.users ON DELETE CASCADE`, mas 25 FKs apontam para `profiles(id)` sem ação, como `churches_created_by_fkey`, `church_memberships_user_id_fkey`, `songs_created_by_fkey` e `pix_charges_confirmed_by_fkey`. Só `push_subscriptions` usa `CASCADE`.
- **Evidência** (local):
  ```
  delete from auth.users where id='…e1';
  ERROR: update or delete on table "profiles" violates foreign key constraint "churches_created_by_fkey" on table "churches"
  ```
- **Impacto:** excluir um usuário pelo painel do Supabase ou por `auth.admin.deleteUser` falha para qualquer pessoa com vínculo ou autoria. O app usa exclusão lógica (`profiles.deleted_at`) e não chama `deleteUser`, então hoje é uma limitação operacional para pedidos de eliminação (LGPD).
- **Recomendação:** documentar que a eliminação é feita por anonimização, ou criar um procedimento (função `SECURITY DEFINER` só para `service_role`) que anonimiza o perfil e trata as FKs de autoria com `SET NULL` em colunas como `created_by`.
- **Dependências:** nenhuma.

### DB-008 — Sete funções de `private` com EXECUTE para PUBLIC
- **Categoria:** Permissões · **Severidade:** LOW · **Status:** COMPROVADO (produção)
- **Objeto:** `private.has_any_ministry_permission`, `has_ministry_permission`, `is_cell_leader`, `is_cell_member`, `is_family_member`, `is_ministry_member` e `is_unavailable_on`.
- **Evidência** (produção, `pg_proc.proacl`):
  ```
  FN private.has_ministry_permission(...) secdef=true ... acl={=X/postgres,postgres=X/postgres,authenticated=X/postgres}
  ```
  As demais funções de `private` têm `revoke … from public`.
- **Impacto:** é baixo, porque `anon` não tem `USAGE` em `private` (`NSP private acl={postgres=UC/postgres,authenticated=U/postgres}`). Mas é uma inconsistência de defesa em profundidade: se um dia `USAGE` for concedido, essas funções `SECURITY DEFINER` ficam expostas.
- **Recomendação:** criar uma migration com `revoke execute on function … from public` para as 7.

### DB-009 — Permissões de ministério arquivado continuam valendo
- **Categoria:** RLS / autorização · **Severidade:** LOW · **Status:** COMPROVADO (corpo da função); impacto é HIPÓTESE
- **Objeto:** `private.has_ministry_permission`, `has_any_ministry_permission` e `is_ministry_member`.
- **Descrição:** nenhuma dessas funções junta com `ministries` para checar `archived_at is null`. O código esconde ministérios arquivados (`src/modules/ministries/queries.ts:14`), mas as permissões e a participação nesses ministérios continuam autorizando escrita e leitura (por exemplo, `content_select` para audiência do ministério).
- **Recomendação:** desativar `ministry_memberships.active` ao arquivar, ou incluir a checagem de `archived_at` nas funções.
- **Dependências:** DB-001.

### DB-010 — `notification_deliveries.notification_id` com FK simples (não amarrada ao `church_id`)
- **Categoria:** Integridade multi-tenant · **Severidade:** LOW · **Status:** COMPROVADO (estrutura); 0 casos em produção
- **Evidência:** é a única FK de tabela com `church_id` para tabela de tenant que não inclui `church_id`:
  ```
  notification_deliveries_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
  ```
  Produção: `deliveries_church_divergente = 0`.
- **Impacto:** viola a regra "FKs compostas `(church_id,id)`" do CLAUDE.md. Hoje as linhas só são gravadas por trigger, então o risco é teórico.
- **Recomendação:** usar FK composta `(church_id, notification_id) → notifications(church_id, id)`, o que exige `unique(church_id,id)` em `notifications`.

### DB-011 — Índice redundante
- **Categoria:** Índices · **Severidade:** LOW · **Status:** COMPROVADO
- **Evidência:** `event_lineup_session_idx (church_id, session_id)` é prefixo do índice único `event_lineup_church_id_session_id_ministry_membership_id_fu_key (church_id, session_id, ministry_membership_id, function)`.
- **Recomendação:** remover o índice redundante numa migration nova.

### DB-012 — 56 FKs sem índice de cobertura (advisor de performance)
- **Categoria:** Índices · **Severidade:** LOW · **Status:** COMPROVADO (advisor)
- **Evidência:** `unindexed_foreign_keys count: 56`, por exemplo `event_setlist_church_id_song_version_id_fkey`, `finance_entries_church_id_category_id_fkey`, `cell_members_church_id_membership_id_fkey` e `prayer_requests_church_id_ministry_id_fkey`.
- **Impacto:** `DELETE` ou `UPDATE` na tabela pai e joins de RLS fazem varredura na tabela filha. É irrelevante no volume atual.
- **Recomendação:** indexar primeiro as FKs usadas em joins e policies (`event_setlist(church_id,song_version_id)`, `cell_members(church_id,membership_id)`, `prayer_interactions(church_id,membership_id)`, `finance_entries(church_id,category_id)`). As FKs de auditoria (`created_by`, `granted_by`) podem ficar sem índice.

### DB-013 — `cron.job_run_details` cresce sem limpeza
- **Categoria:** Operação · **Severidade:** LOW · **Status:** COMPROVADO
- **Evidência:** produção tem `cron_run_details_total = 4269`. O job de publicação roda a cada minuto, cerca de 1.440 linhas por dia, ou 525 mil por ano. `private.run_retention()` não limpa `cron.job_run_details`, e nenhuma migration menciona essa tabela.
- **Recomendação:** agendar `delete from cron.job_run_details where end_time < now() - interval '7 days'`, ou reduzir a frequência e o log (`cron.log_run`).

### DB-014 — Tabelas sem uso no código
- **Categoria:** Código morto / schema · **Severidade:** LOW · **Status:** COMPROVADO
- **Objeto:**
  - `public.contributions`: tabela legada com 4 policies (insert, update e delete para admin), audit trigger e 0 linhas em produção. O fluxo real usa `pix_charges` e `finance_entries`.
  - `public.idempotency_keys`: nenhuma leitura ou escrita em `src/`, só o `DELETE` da retenção.
  - `public.audit_logs`: gravada por 20 triggers, sem leitura no app nem retenção.
- **Evidência:** a busca por `from("contributions")`, `idempotency_keys` e `audit_logs` em `src/` não retorna nada (as ocorrências de "contributions" são nomes de rota).
- **Recomendação:** decidir entre remover (`contributions`, `idempotency_keys`) por migration nova ou documentar o propósito. Definir política de retenção e visualização para `audit_logs`.

### DB-015 — `ai_finish_run` aceita status, modelo e tokens informados pelo cliente autenticado
- **Categoria:** Integridade de dados / IA · **Severidade:** LOW · **Status:** COMPROVADO (corpo da função)
- **Descrição:** `public.ai_finish_run` é executável por `authenticated` e grava `status` (incluindo `'validated'`), `model`, contagens de tokens, `raw_output` e `validation_report` vindos do chamador, desde que `requested_by = auth.uid()`. Quem já tem `manage_schedule` pode marcar um run como validado sem passar pela validação do servidor e depois aceitá-lo.
- **Mitigação existente:** `ai_accept_schedule_run` insere só como `draft`, e o trigger `event_lineup_guard` reaplica as regras R-07..R-10. O usuário já poderia escrever a escala diretamente.
- **Impacto:** a telemetria e auditoria de IA (modelo, tokens, relatório) podem ser forjadas. Isso enfraquece o requisito "validação determinística → revisão humana" como trilha auditável.
- **Recomendação:** restringir `ai_finish_run` a `service_role`, chamando-o do servidor depois da validação, ou assinar e verificar o relatório.

### DB-016 — Proteção contra senhas vazadas desativada (Auth)
- **Categoria:** Segurança (configuração Supabase) · **Severidade:** LOW · **Status:** COMPROVADO (advisor)
- **Evidência:** `auth_leaked_password_protection: Leaked password protection is currently disabled.`
- **Recomendação:** ativar em Authentication → Policies (HaveIBeenPwned).

### DB-017 — Advisor: 25 RPCs `SECURITY DEFINER` executáveis por `authenticated`
- **Categoria:** Segurança · **Severidade:** INFO · **Status:** COMPROVADO (revisado)
- **Descrição:** todas as 25 RPCs contêm checagem via `auth.uid()` ou `private.is_*`, `has_*`, `current_*` ou `can_*`. A verificação foi feita com regex sobre `prosrc`, e eu li `publish_due_content`, `church_directory`, `content_response_counts`, `church_engagement_overview`, `get_ministry_availability`, `my_pending_join_requests`, `ai_finish_run` e `ai_accept_schedule_run`. O aviso reflete uma escolha de projeto. Observação: `get_ministry_availability` responde "sessão inexistente" contra "sem permissão", um oráculo de existência de UUID entre tenants de impacto desprezível.

### DB-018 — Várias policies permissivas na mesma ação
- **Severidade:** INFO · **Status:** COMPROVADO (advisor)
- `song_collections` e `song_collection_items` têm `FOR ALL` (escrita) e `FOR SELECT` ao mesmo tempo, e `event_lineup` tem dois `UPDATE` (`lineup_update_manager` e `lineup_update_own`). É correto, mas o Postgres avalia todas. Para reduzir custo, separar a policy `FOR ALL` em INSERT, UPDATE e DELETE.

### DB-019 — Privilégios padrão de produção concedem ALL a `anon` em objetos novos de `public`
- **Severidade:** INFO · **Status:** COMPROVADO
- **Evidência:** `pg_default_acl` em produção: `postgres public r {…anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres…}`, e o mesmo para funções (`anon=X`). Hoje nenhuma tabela ou função tem grant para `anon`, porque toda migration faz `revoke` explícito. Uma migration futura que esqueça o `revoke` expõe o objeto a `anon`, protegido só pela RLS. O teste `01_supabase_default_privileges.sql` cobre esse cenário; vale torná-lo obrigatório no CI.

### DB-020 — Leitura de comunicados faz escrita
- **Severidade:** INFO · **Status:** COMPROVADO
- `src/modules/content/queries.ts:18` chama `rpc("publish_due_content")` (um `UPDATE`) a cada listagem, de forma redundante com o `pg_cron` por minuto, que está ativo em produção com 4.264 execuções bem-sucedidas em 3 dias. Isso gera escrita e bloqueio de linha em cada GET.

### DB-021 — CHECK com `CURRENT_DATE`
- **Severidade:** INFO · **Status:** COMPROVADO
- `finance_entries_occurred_on_check CHECK (occurred_on <= CURRENT_DATE …)`: CHECK com função não imutável só é validado na escrita. Pode falhar em restauração e reprocessamento em fuso diferente. Considerar trigger.

### DB-022 — "Índices não usados" sem significado no volume atual
- **Severidade:** INFO · **Status:** COMPROVADO
- 77 índices com `idx_scan = 0` (estatísticas desde 2026-11-13), incluindo PKs, com tabelas de 0 a 28 linhas. Não recomendo remover nada com base nisso. Reavaliar com volume real.

### DB-023 — Todo membro ativo vê todos os vínculos da igreja
- **Severidade:** INFO · **Status:** COMPROVADO
- `memberships_select`: `user_id = auth.uid() OR private.is_active_member(church_id)` expõe `user_id`, `role`, `status` e `is_owner` de todos os vínculos a qualquer membro ativo. `church_directory` também expõe nome e avatar. É coerente com a decisão "member_visibility" de 2026-11-29. Fica registrado para a revisão de privacidade (LGPD, minimização).

## 5. Verificado e OK

- **Paridade de schema:** 1.380 de 1.383 objetos idênticos entre produção e migrations (colunas, tipos, defaults, constraints, índices, corpos de função, policies, triggers, ACLs de tabela e coluna, enums). O overload antigo de `create_song` não existe em produção; foi removido corretamente por `20261130000200`.
- **RLS:** ligada nas 52 tabelas. `idempotency_keys` e `rate_limit_buckets` têm RLS sem policy, e só `service_role` acessa, o que é intencional. `church_mercadopago_accounts` tem `FOR ALL USING false WITH CHECK false`.
- **WITH CHECK:** todas as policies UPDATE e INSERT têm `WITH CHECK`, e as `FOR ALL` também.
- **auth.uid():** sempre envolto em `(select auth.uid())` nas policies.
- **Recursão de RLS:** as policies que consultam outras tabelas usam funções `SECURITY DEFINER` ou `EXISTS` sobre tabelas com RLS própria, sem ciclo (não houve erro de recursão nos testes com 20 mil linhas).
- **Funções:** as 80 de `public` e `private` têm `search_path=''`. Funções de trigger não têm EXECUTE para usuários. Funções de serviço (`claim_notification_deliveries`, `rate_limit_hit`, `ai_repertoire_*`, `drop_push_subscription`) só são executáveis por `service_role`.
- **Grants:** `anon` sem grant em tabelas e funções em produção. Grants de coluna restringem a escrita de `authenticated` em `profiles`, `churches`, `church_settings`, `church_memberships` (role, status, is_owner, protegidos por `memberships_guard` e pelo CHECK `is_owner → role='admin'`), `pix_charges` (apenas valor e finalidade no INSERT), `finance_entries` (apenas campos de estorno no UPDATE), `notifications.read_at` e `data_subject_requests`.
- **Multi-tenant:** todas as tabelas de igreja têm `church_id NOT NULL`, exceto `audit_logs` e `consent_records`, de propósito. Todas as FKs entre tabelas de tenant são compostas `(church_id, …)`, exceto DB-010.
- **Auditoria:** 20 tabelas sensíveis com `audit_row_change`, e `audit_logs` imutável (`audit_logs_immutable`).
- **Código × schema:** nenhuma coluna usada em `.select/.eq/.order/...` inexistente no banco (o único alerta do script era falso positivo de `referencedTable`, que virou o DB-004). Os `z.enum` do código batem com os enums do banco (`membership_status` com `pending`, `charge_status`, `lineup_status` etc.).
- **Service role:** só aparece em 5 arquivos `server-only`, e as escritas em `pix_charges` filtram por `church_id` e `id`, com atualização otimista por status.
- **pg_cron em produção:** `igrejaqua-retention` (03:17 diário) e `igrejaqua-publish-due-content` (por minuto), ambos ativos e com status `succeeded`, e versionados nas migrations `001300` e `001600`.
- **Trigger `on_auth_user_created`** presente em produção e versionado (`20261126000200:124`).
- **Extensões no schema `extensions`**, e não em `public`.

## 6. Integridade de dados em produção (contagens)

| Verificação | Resultado |
|---|---|
| `auth.users` sem `profiles` | 0 |
| igrejas sem `church_settings` | 0 |
| igrejas ativas sem admin ativo | 0 |
| igrejas sem owner ativo | 0 |
| `notification_deliveries` com `church_id` ≠ da notificação | 0 |
| `pix_charges` aprovadas sem lançamento financeiro | 0 |
| lançamentos ativos de cobrança não aprovada | 0 |
| `ai_generation_runs` pendentes há mais de 1 h | 0 |
| perfis excluídos (soft) com vínculo ativo | 0 |
| músicas ativas sem nenhuma versão | 0 |
| `audit_logs` sem `church_id` | 0 |
| vínculos por status | `{"active":3}` |

## 7. Artefatos da auditoria (fora do repositório)

`/tmp/dbaudit/canon.sql`, `canon_md5n.sql` (comparação de schema), `colcheck.py` (código × colunas), `t1.sql` (igreja suspensa), `t2.sql` (custo de RLS), `ord.mjs` (URL do PostgREST), e os bancos locais `iq_db_audit` e `iq_db_audit_dp`.
