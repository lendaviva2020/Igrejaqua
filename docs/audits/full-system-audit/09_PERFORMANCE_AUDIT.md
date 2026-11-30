# 09 — Auditoria de Performance e Red Team independente (AGENT 08)

Data: 2026-11-30 · Commit auditado: `339969f` (feat(repertório): Smart Song Finder & Chord Library) · Modo: somente leitura

## Resumo

| Severidade | Performance (PERF) | Red Team (RT) | Total |
|---|---|---|---|
| CRITICAL | 0 | 0 | 0 |
| HIGH | 0 | 1 | 1 |
| MEDIUM | 3 | 4 | 7 |
| LOW | 6 | 5 | 11 |
| INFO | 2 | 2 | 4 |

Os cinco achados mais graves:

1. **RT-001 (HIGH)**: regex com custo quadrático no importador de cifras. Uma página externa de 400 KB trava o event loop por 16 s, e o limite aceito é de 1,5 MB. Qualquer pessoa cadastrada chega a esse caminho: basta criar a própria igreja e virar administração.
2. **RT-002 (MEDIUM)**: o `safeNextPath` deixa passar segmentos de ponto (`/.//evil.com` vira `//evil.com`). Isso abre redirecionamento para fora do site após o login e no `/callback`.
3. **RT-003 (MEDIUM)**: os limites de taxa ficam só nas server actions. As RPCs e tabelas no PostgREST aceitam chamada direta com o JWT da própria pessoa. Reproduzido com 50 igrejas, 200 pedidos de oração e 1000 cobranças criados sem limite.
4. **RT-004 (MEDIUM)**: um membro comum, sem nenhuma permissão, esgota em 59 ms a cota diária de IA da igreja (300 execuções). Com isso a IA fica bloqueada para a administração por 24 h.
5. **RT-005 (MEDIUM)**: com `ai_finish_run`, quem pediu a execução grava o próprio resultado: `status='validated'`, tokens, `raw_output` e `validation_report` arbitrários. A trilha auditável da IA deixa de provar que houve validação determinística.

Na Parte A, o ponto principal é o custo da RLS: ela chama funções `SECURITY DEFINER` **por linha**. Medido: 34,8 ms contra 2,5 ms sem RLS (14×) para 5000 músicas. Além disso, cada navegação faz de 2 a 4 chamadas ao servidor Auth.

## Metodologia

- **Leitura estática** de `src/` (proxy, layouts, páginas, server actions, rotas de API, `lib/ai`, `lib/security`, importador) e de `supabase/migrations/*.sql`, que somam 3325 linhas.
- **Banco local próprio** `iq_redteam` (PGHOST=/tmp, PGPORT=54329, PGUSER=pgtest), montado com `00_supabase_shim.sql`, `01_supabase_default_privileges.sql` (simula os GRANTs padrão do Supabase) e todas as migrations em ordem. Os scripts adversariais ficaram em `/tmp/rt/*.sql`. No meio do trabalho o servidor Postgres local caiu e foi religado com `pg_ctl` no mesmo diretório de dados (`/tmp/pgdata/d`).
- **Funções puras de `src/`** executadas isoladamente com `node --experimental-strip-types` e `node_modules/.bin/jiti`. Os scripts estão em `/tmp/rt/*.ts`. Nenhum arquivo foi criado no repositório, exceto este relatório.
- **Build**: usei o `.next/` gerado por outro agente às 14:41 UTC (BUILD_ID presente) e inspecionei `static/chunks`, `build-manifest.json` e os `*_client-reference-manifest.js`.
- **Produção** (`edduufmfnxyjexenttlq`): consultei só metadados: `get_project`, `pg_stat_user_tables`, `pg_stat_statements` normalizado, `cron.job`, a contagem e o tamanho de `cron.job_run_details` e `pg_db_role_setting`. Nenhuma linha de dado de usuário foi lida.
- **Achados**: cada um está marcado como **COMPROVADO**, quando reproduzi com saída real, ou **HIPÓTESE**, quando a conclusão vem da leitura do código e não foi executada.

Contexto de produção observado:
- Supabase está em `us-west-2` e as funções Vercel em `pdx1`, a mesma região.
- O volume é mínimo: `churches` tem 1 linha viva e `church_memberships` tem 3. Os números de performance abaixo vêm de cargas sintéticas no banco local.
- `statement_timeout` é de 8 s para `authenticated` e 3 s para `anon`.

---

## Parte A — Performance

### PERF-001 — Políticas RLS chamam funções SECURITY DEFINER por linha (14× mais lento)
- **Categoria:** Backend / Banco (RLS)
- **Severidade:** MEDIUM
- **Arquivo:linha:** `supabase/migrations/20261126000600_rls_policies_grants.sql:112-114` (`songs_select`), mesmo padrão em ~150 políticas; helpers em `20261126000200_identity_tenancy.sql:83-108`
- **Descrição:** as políticas usam `private.is_active_member(church_id)` e `private.has_any_ministry_permission(church_id, …)` com a coluna como argumento. O Postgres não consegue transformar essa chamada em initPlan, então a função roda uma vez para cada linha candidata e faz um join `church_memberships × churches` a cada vez. Como as consultas do app sempre filtram `church_id = $1`, o resultado das funções é o mesmo em todas as linhas.
- **Evidência** (5000 músicas, membro comum, `/tmp/rt/rt_rls.sql`):
  ```
  -- como authenticated (com RLS)
  Seq Scan on songs (actual time=0.623..32.731 rows=5000 loops=1)
    Filter: (... AND private.is_active_member(church_id) AND ((deleted_at IS NULL) OR private.has_any_ministry_permission(...)))
  Execution Time: 34.775 ms
  -- mesma consulta sem RLS
  Execution Time: 2.509 ms
  ```
- **Como reproduzir:** `psql -d iq_redteam -f /tmp/rt/rt_rls.sql`.
- **Impacto:** a latência cresce em linha reta com o tamanho das tabelas, como `songs`, `notifications`, `event_lineup`, `finance_entries` e `audit_logs`. Com 50 mil linhas por tabela o custo chega perto de 350 ms por consulta. Igrejas grandes e o painel com várias consultas em paralelo ficam lentos.
- **Recomendação:**
  - Trocar o padrão por `church_id = any (select private.my_active_church_ids())`, uma função `stable` sem argumento que devolve o conjunto do usuário e é avaliada uma vez como initPlan. Outra saída é `(select private.is_active_member(<constante>))` quando houver constante.
  - Medir de novo com pgTAP e `EXPLAIN`.
  - Criar o índice `songs (church_id, title) where deleted_at is null` para a ordenação.
- **Status:** COMPROVADO

### PERF-002 — 2 a 4 chamadas ao servidor Auth por navegação
- **Categoria:** Backend / waterfall
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/proxy.ts:39` → `src/lib/supabase/proxy-session.ts:20` (`getUser`); `src/lib/auth/context.ts:37-44` (`requireUser` → `getUser`); `src/lib/auth/assurance.ts:20-23` (`getClaims` + `getUser` de novo, para admins); `src/app/(app)/layout.tsx:12-13`
- **Descrição:** o proxy valida a sessão com `getUser()`, que é uma requisição HTTP ao Auth. O layout faz a mesma validação de novo em `requireUser`. Para admins, `getVerifiedAssurance` faz um terceiro `getUser()` mais um `getClaims()`, que vira outra ida ao Auth quando a chave JWT é simétrica.
  A ordem das chamadas em série é `getUser (proxy)` → `getUser (layout)` → `listMyChurches` → `[getClaims ‖ getUser ‖ ministry_memberships]` → `countUnreadNotifications` / consultas da página. São pelo menos 4 idas e voltas em série antes de a página consultar dados. O `cache()` do React só evita repetição dentro da renderização, não entre o proxy e a renderização.
- **Evidência:** leitura do código nas linhas citadas. A latência real não foi medida porque não há GoTrue local.
- **Impacto:** TTFB maior em todas as telas autenticadas e em cada server action. O consumo de cota do Auth também sobe, junto com o risco de esbarrar nos limites de taxa do Supabase Auth em pico (ver RT-011).
- **Recomendação:**
  - No layout, usar `getClaims()`, que verifica o JWT localmente com chaves assimétricas e JWKS em cache, já que o proxy validou com `getUser()` na mesma requisição.
  - Em `getVerifiedAssurance`, reaproveitar o usuário de `requireUser()` (os fatores vêm no mesmo objeto) em vez de chamar `getUser()` de novo.
- **Status:** COMPROVADO no caminho de código; o impacto em milissegundos é HIPÓTESE.

### PERF-003 — Job de repertório por IA: no máximo 10 sessões por dia em toda a plataforma, em série, perto do `maxDuration`
- **Categoria:** Backend / escalabilidade de jobs
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/lib/ai/config.ts:7-16` (`sessionsPerRun: 10`); `src/lib/ai/repertoire.ts:78-108` (laço sequencial); `src/app/api/cron/repertoire/route.ts:9` (`maxDuration = 300`); `supabase/migrations/20261127000300_ai_repertoire.sql:15-35` (`ai_repertoire_due_sessions` é global, `order by starts_at`)
- **Descrição:** a seleção de sessões elegíveis é global, não por igreja, e limitada a 10 por execução diária. Cada sessão faz até 3 tentativas de 30 s mais backoff, ou seja, 91,5 s no pior caso.
  Com respostas lentas que dão certo na terceira tentativa (cerca de 89 s cada), 10 sessões passam de 300 s e a função é encerrada no meio do lote.
  Com muitas igrejas, as sessões dos próximos 5 dias passam de 10 por dia e as mais distantes nunca recebem rascunho: só as 10 mais próximas no tempo são atendidas.
  O agendamento também não existe: `vercel.json` não tem `crons`, e em produção o `cron.job` tem só `igrejaqua-publish-due-content` e `igrejaqua-retention`. `/api/cron/repertoire` e `/api/cron/deliver` dependem de um agendador externo que não foi encontrado.
- **Evidência:** `cron.job` em produção → `[{"jobname":"igrejaqua-publish-due-content","schedule":"* * * * *"},{"jobname":"igrejaqua-retention","schedule":"17 3 * * *"}]`. As constantes e o laço estão nos arquivos citados.
- **Impacto:** o recurso degrada sem aviso conforme o número de clientes cresce, e e-mails e push não são entregues sem o agendador.
- **Recomendação:**
  - Paginar por igreja, com fila e `limit` por igreja.
  - Processar com concorrência limitada (2 a 3 em paralelo) e controlar o tempo restante em relação a `maxDuration`.
  - Agendar as duas rotas em `vercel.json` (`crons`) ou pelo `pg_cron` + `pg_net`.
- **Status:** COMPROVADO (código e metadados de produção)

### PERF-004 — `zod` completo (108 KB, 30 KB gzip) baixado em TODAS as páginas por causa do relatório de Web Vitals
- **Categoria:** Frontend / bundle
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/layout.tsx:11` → `src/components/perf/web-vitals-reporter.tsx:4` → `src/lib/perf/web-vitals.ts:1` (`import { z } from "zod"`)
- **Descrição:** o componente client da raiz só precisa de `WEB_VITAL_NAMES` e `normalizeRoute`, mas importa o módulo que define o schema zod. O zod inteiro entra no grupo de chunks do layout raiz, inclusive na home institucional, em `/login` e em `/privacidade`.
- **Evidência:** o chunk `.next/static/chunks/2zgvnr5d2i2da.js` tem 108590 bytes, 30654 gzip, e 388 ocorrências de `zod`. No manifest de `/(marketing)/page`, o chunk vem pelos módulos `src/components/perf/web-vitals-reporter.tsx`, `service-worker-register.tsx`, `layout-router.js` e outros do layout raiz.
- **Como reproduzir:** carregar `.next/server/app/(marketing)/page_client-reference-manifest.js` e filtrar os `clientModules` cujos `chunks` contêm `2zgvnr5d2i2da` (script na seção de metodologia).
- **Impacto:** cerca de 30 KB gzip a mais de JS para baixar, analisar e executar em toda primeira visita, inclusive em celulares de entrada.
- **Recomendação:** mover as constantes e `normalizeRoute` para `web-vitals-shared.ts` sem zod e deixar o schema só na rota `/api/vitals`. Formulários que precisam de zod no cliente continuam carregando sob demanda.
- **Status:** COMPROVADO

### PERF-005 — O diretório inteiro da igreja (`church_directory`) é baixado em várias páginas só para trocar ids por nomes
- **Categoria:** Backend / payload
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/schedules/queries.ts:17`, `attendance/queries.ts:20`, `ministries/member-queries.ts:29`, `contributions/queries.ts:30`, `content/queries.ts:95`, `settings/queries.ts:35`, `members/queries.ts:12`, `prayer/queries.ts:25`, `lib/ai/collectors/schedule.ts:64`
- **Descrição:** a RPC não tem filtro nem `limit` e devolve todos os membros. As páginas usam o resultado para montar um `Map` e mostram só alguns nomes.
- **Evidência:** com 5002 vínculos, o banco devolve 5002 linhas e 352 kB (`pg_column_size`) em cerca de 3 a 5 ms. O JSON trafegado é maior que isso, e cada página ainda repete o parse com zod.
- **Impacto:** em igrejas grandes, centenas de KB por render e CPU de servidor gasta no parse a cada navegação.
- **Recomendação:** criar a RPC `church_directory_names(p_church, p_membership_ids uuid[])` e fazer o join no próprio SQL (`select … join church_directory`).
- **Status:** COMPROVADO

### PERF-006 — Truncamento silencioso de listas e filtro em memória (repertório)
- **Categoria:** Backend / corretude e performance
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/repertoire/queries.ts:6-17` (`limit(500)`), `:54-66` (`limit(1000)`); `src/modules/repertoire/finder-actions.ts:73-74,159-163`
- **Descrição:** a busca por nome e a detecção de duplicatas carregam as 500 primeiras músicas em ordem alfabética e filtram em memória. Músicas depois da 500ª nunca aparecem na busca e nunca são apontadas como duplicadas. Também não há aviso quando o limite de 1000 da página de repertório é atingido. Há índice trigram em `songs.title` (`songs_title_trgm_idx`), mas o app não o usa.
- **Evidência:** leitura do código citado.
- **Impacto:** duplicatas criadas sem aviso e busca incompleta em acervos grandes, além de transferência desnecessária.
- **Recomendação:** filtrar no banco com `ilike`/trigram e `limit 10`, verificar duplicata pelo índice `(church_id, lower(artist))` mais similaridade de título, e paginar a biblioteca.
- **Status:** COMPROVADO (estático)

### PERF-007 — Envio de e-mail sem timeout e fila processada em série
- **Categoria:** Backend / ponto único de falha
- **Severidade:** LOW
- **Arquivo:linha:** `src/lib/notifications/email.ts:36-41` (fetch ao Resend sem `signal`); `src/lib/notifications/deliver.ts:39-70`
- **Descrição:** o `fetch` ao Resend não tem `AbortSignal.timeout`, ao contrário do Mercado Pago (`mercadopago.ts:68`) e do push (`timeout: 10_000`). A fila de 25 itens é processada em série: uma API lenta segura a invocação até o limite da função.
- **Evidência:** código citado.
- **Impacto:** se o Resend degradar, a execução fica pendurada e os itens já reivindicados (`claim`) só voltam para a fila depois da janela de reprocessamento.
- **Recomendação:** usar `AbortSignal.timeout(10_000)` e concorrência limitada, por exemplo `Promise.allSettled` em blocos de 5.
- **Status:** COMPROVADO (estático)

### PERF-008 — Timeout do cliente de IA não cobre a leitura do corpo, e o disjuntor fica só em memória
- **Categoria:** Backend / resiliência
- **Severidade:** LOW
- **Arquivo:linha:** `src/lib/ai/client.ts:69-90` (`clearTimeout` no `finally` antes de `response.json()` na linha 99); `:155` (`sharedBreaker` por instância)
- **Descrição:** o `AbortController` é desarmado assim que os cabeçalhos chegam, então um corpo lento fica sem limite de tempo. O disjuntor é um objeto de módulo: cada instância Fluid tem o seu, e ele zera a cada cold start.
- **Evidência:** código citado; não executado contra o provedor.
- **Impacto:** com o provedor degradado, as instâncias continuam tentando e a ação do usuário pode passar de 30 s.
- **Recomendação:** limpar o timer só depois de `response.json()` e, se possível, guardar o estado do disjuntor em armazenamento compartilhado (tabela, Edge Config ou Runtime Cache).
- **Status:** HIPÓTESE

### PERF-009 — Job `publish_due_content` a cada minuto sem índice de apoio, e histórico do pg_cron sem retenção
- **Categoria:** Banco
- **Severidade:** LOW
- **Arquivo:linha:** `supabase/migrations/20261126001300_scheduled_publishing.sql:5-17,36`; índice existente só em `(church_id, status, published_at)` (`20261126000500…:26`)
- **Descrição:** o `UPDATE … where status='scheduled' and publish_at <= now()` sem `church_id` não usa o índice, que começa por `church_id`, e varre a tabela inteira a cada minuto. `cron.job_run_details` cresce cerca de 1440 linhas por dia sem limpeza.
- **Evidência (produção, metadado):** `cron.job_run_details` → `{"runs":4269,"size":"768 kB","desde":"2026-11-27"}`.
- **Recomendação:** criar o índice parcial `create index … (publish_at) where status = 'scheduled' and deleted_at is null` e um job semanal `delete from cron.job_run_details where end_time < now() - interval '7 days'`.
- **Status:** COMPROVADO

### PERF-010 — Biblioteca WorshipCommons (~2 MB JSON): custo de cold start aceitável
- **Categoria:** Backend / memória
- **Severidade:** INFO
- **Arquivo:linha:** `src/modules/repertoire/library/catalog.ts:33-46`
- **Evidência** (`/tmp/rt/lib-bench.mts`):
  ```
  {"songs":1214,"jsonParseMs":"18.8","zodParseMs":"23.4","indexMs":"1.5","searchEmptyQueryAvgMs":"1.7","heapMB":"19.3"}
  ```
- **Leitura:** cerca de 45 ms no primeiro uso por instância e uns 15 MB de heap. O cache do módulo tem tamanho fixo, sem vazamento. Ponto de atenção: `libraryCandidates()` recria um array de 1214 objetos a cada chamada. Seria melhor memorizar.
- **Status:** COMPROVADO

### PERF-011 — Todas as páginas são dinâmicas (nonce de CSP + `connection()`), inclusive as institucionais
- **Categoria:** Frontend / cache de CDN
- **Severidade:** INFO
- **Arquivo:linha:** `src/app/layout.tsx:28-32`; `src/proxy.ts:30-35`
- **Descrição:** é uma escolha consciente: a CSP com nonce exige renderização por requisição. Em consequência, `/`, `/privacidade` e `/termos` não ficam em cache de CDN, e só `_global-error.html` é pré-renderizado. Para quem acessa do Brasil, cada navegação vai até `pdx1` (Oregon).
- **Recomendação:** avaliar CSP com hash para as páginas institucionais estáticas, ou um grupo de rotas sem nonce e com `script-src 'self'`. A longo prazo, avaliar `gru1` + `sa-east-1` para o público brasileiro.
- **Status:** COMPROVADO (build)

---

## Parte B — Red Team

### RT-001 — Negação de serviço por regex com custo quadrático no importador (ReDoS)
- **Categoria:** DoS / abuso de custo
- **Severidade:** HIGH
- **Arquivo:linha:** `src/modules/repertoire/import/extract.ts:58-59` (`<meta[^>]+…`), `:169` (`<script[\s\S]*?<\/script>`), `:74`, `:105`, `:112`; chamada em `src/modules/repertoire/sources/adapters.ts:151-157` (adaptador genérico)
- **Descrição:** `extractSongFromHtml` recebe até 1,5 MB de HTML de qualquer site https público. Os padrões `<meta[^>]+…` e `<script[\s\S]*?<\/script>` voltam ao início para cada `<meta`/`<script` sem fechamento, o que dá custo O(n²). A execução é síncrona e bloqueia o event loop da instância, com todas as requisições concorrentes dela.
  Para usar o importador é preciso `repertoire.manage`. Qualquer conta nova consegue isso criando a própria igreja (`create_church` a torna admin; ver RT-003, sem limite real).
- **Evidência** (`/tmp/rt/redos.ts`, `/tmp/rt/redos2.ts`):
  ```
  extractSongFromHtml("<meta " repetido, 25 KB) 139 ms
  extractSongFromHtml("<meta " repetido, 50 KB) 595 ms
  extractSongFromHtml("<meta " repetido, 100 KB) 1911 ms
  extractSongFromHtml("<script " repetido, 100 KB) 1360 ms
  400 KB: 16169 ms
  ```
  Extrapolação quadrática para 1,5 MB: vários minutos de CPU, até o `maxDuration`.
- **Como reproduzir:** hospedar em `https://atacante.example/x` um `text/html` com `"<meta ".repeat(250000)`. Como líder de qualquer igreja, colar o link no “Encontrar música”. São até 30 chamadas por hora por usuário, multiplicáveis com várias contas.
- **Impacto:** instâncias travadas, latência alta para outros clientes na mesma instância Fluid e custo de CPU na Vercel.
- **Recomendação:**
  - Reduzir o limite de HTML processado, por exemplo os primeiros 256 KB.
  - Trocar as regex de busca por um parser linear (`parse5` ou `htmlparser2`) ou por padrões com limite explícito, como `<meta[^>]{0,2048}`.
  - Executar a extração num `Worker` com timeout.
  - Criar teste de regressão com entradas patológicas e orçamento de tempo.
- **Status:** COMPROVADO

### RT-002 — Redirecionamento aberto: `safeNextPath` aceita segmentos de ponto que viram `//host`
- **Categoria:** Open redirect / phishing
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/lib/security/safe-redirect.ts:3-12`; consumidores: `src/modules/identity/actions.ts:26` (login), `:35` (cadastro → e-mail de confirmação), `:80` (Google), `src/app/(auth)/callback/route.ts:9-13`, `src/app/(auth)/login/login-form.tsx:29`
- **Descrição:** a função checa `//` no texto **antes** de normalizar e devolve `url.pathname` **depois** da normalização WHATWG, que remove `.` e `..`. Então `/.//evil.com` passa na checagem e vira `//evil.com`, uma URL relativa ao protocolo.
  No login, `router.replace("//evil.com")` cai em `isExternalURL` e o Next faz navegação completa (`navigate-reducer.js:33-35`, `completeHardNavigation`). No `/callback`, `new URL("//evil.com", origin)` vira `https://evil.com/`.
- **Evidência** (`/tmp/rt/snp.mts`):
  ```
  "/.//evil.com" => "//evil.com"
  "/a/..//evil.com" => "//evil.com"
  "/%2e//evil.com" => "//evil.com"
  "/%2e%2e//evil.com/x" => "//evil.com/x"
  "//evil.com" => "/dashboard"      (o caso óbvio é barrado)
  ```
  `new URL("//evil.com","https://igrejaqua.app").href` → `https://evil.com/`.
- **Como reproduzir:** enviar à vítima `https://<app>/login?next=/.//evil.com`. Depois do login válido, o navegador vai para `https://evil.com/`. O mesmo vale para `/cadastro?next=/.//evil.com`: o link do e-mail de confirmação passa pelo `/callback` e redireciona.
- **Impacto:** phishing com credibilidade (“sessão expirada, digite a senha de novo”) logo depois de um login legítimo.
- **Recomendação:** validar o resultado **normalizado**: `const out = url.pathname + url.search; if (out.startsWith("//") || out.includes("\\")) return fallback;`. Também é possível montar a URL final e comparar a origem: `new URL(out, base).origin === base.origin`. Acrescentar esses casos aos testes unitários.
- **Status:** COMPROVADO (função e caminho do router do Next; não testado no navegador)

### RT-003 — Os limites de taxa do app são contornados chamando o PostgREST diretamente
- **Categoria:** Lógica / abuso
- **Severidade:** MEDIUM
- **Arquivo:linha:**
  - Limites: `src/modules/churches/actions.ts:30` (3 igrejas/dia), `src/modules/prayer/actions.ts:15` (10/h), `src/modules/contributions/actions.ts:32` (5 cobranças/h), `src/lib/ai/assist.ts:36` (20/h).
  - SQL exposto: `create_church` (`20261126000200…:170`), `create_prayer_request` (`20261126000500…:246`), `grant insert … on public.pix_charges` (`20261126001100_pix_charges.sql:36`), `ai_begin_assist_run`.
- **Descrição:** o próprio servidor usa o PostgREST com o JWT do usuário, então a Data API está exposta. A chave publicável é pública e a pessoa tem o próprio access token nos cookies. Por isso toda RPC ou tabela com GRANT para `authenticated` pode ser chamada direto, sem passar pela server action nem pelo `allow()`.
- **Evidência** (`/tmp/rt/rt_rl.sql`, `/tmp/rt/rt_pix.sql`, como membro comum):
  ```
   igrejas_criadas = 50
   pedidos_oracao  = 200
   charges_pendentes | linhas_auditoria
                1000 |             1000
  ```
- **Impacto:**
  - Igrejas criadas sem limite. Isso facilita o RT-001 e polui o banco.
  - Spam de pedidos de oração para moderação.
  - Cobranças pendentes falsas, cada uma gerando linha em `audit_logs`.
  - Volume no banco e custo.
- **Recomendação:**
  - Aplicar o limite dentro das RPCs, chamando `public.rate_limit_hit` internamente com chave `auth.uid()`.
  - Retirar os GRANTs de INSERT direto em `pix_charges` e fazer o INSERT só por RPC/servidor.
  - Como alternativa, usar `pre-request` do PostgREST ou limites por role no Supabase.
- **Status:** COMPROVADO

### RT-004 — Qualquer membro esgota a cota diária de IA da igreja inteira
- **Categoria:** DoS lógico / abuso de custo
- **Severidade:** MEDIUM
- **Arquivo:linha:** `supabase/migrations/20261130000100_ai_chord_draft.sql:10,28-30`
- **Descrição:** `ai_begin_assist_run` aceita `bible_explain` de qualquer membro ativo e conta `count(*)` de execuções da igreja nas últimas 24 h, com teto de 300. A RPC não chama o provedor de IA, só registra. Assim, um membro consegue criar 300 linhas `pending` e bloquear todos os assistentes (comunicados, cifra, insights) para a administração por 24 h. O contador também não tem trava, então chamadas concorrentes passam do teto.
- **Evidência** (`/tmp/rt/rt_ai.sql`):
  ```
   runs_criados = 300          Time: 59.191 ms   (membro comum)
  -- em seguida, como ADMIN:
  ERROR:  limite diário de IA da igreja atingido
  ```
- **Impacto:** a IA da igreja fica indisponível por 24 h a partir de uma conta de menor privilégio.
- **Recomendação:**
  - Contar o teto só para execuções que chegaram ao provedor (`status <> 'pending'` ou `model is not null`), ou registrar o run no servidor com service role depois do `allow()`.
  - Criar uma cota por usuário dentro da RPC.
  - Expirar `pending` antigos.
- **Status:** COMPROVADO

### RT-005 — `ai_finish_run` permite ao solicitante gravar o próprio resultado “validado”
- **Categoria:** Integridade da trilha de IA / quebra da regra “validação determinística”
- **Severidade:** MEDIUM
- **Arquivo:linha:** `supabase/migrations/20261126001400_ai_engine.sql:32-50,104,108`; consumo em `ai_accept_schedule_run` (`:53-81`)
- **Descrição:** a função é executável por `authenticated` e só exige `requested_by = auth.uid()`. Status (`validated`), modelo, contagem de tokens (inclusive negativa), `raw_output` e `validation_report` vêm do cliente. Para execuções de escala, o `validation_report.accepted` forjado vira rascunho em `event_lineup` ao chamar `ai_accept_schedule_run`.
  O gatilho `event_lineup_guard` ainda reaplica R-07..R-10, e quem tem `manage_schedule` já poderia criar o rascunho manualmente, por isso não há escalonamento de privilégio. Mas o registro “IA gerou → validação determinística aprovou” deixa de ser confiável, e a contabilidade de tokens pode ser falsificada.
- **Evidência** (`/tmp/rt/rt_ai2.sql`, membro comum finalizando o próprio run):
  ```
       kind      |  status   |     model      | request_token_count | response_token_count |       raw_output       |        validation_report
  bible_explain | validated | modelo-forjado |                  -5 |           2000000000 | {"choices": "forjado"} | {"accepted": [{"x": "forjado"}]}
  ```
- **Recomendação:**
  - Revogar `ai_finish_run` de `authenticated` e finalizar pelo servidor com service role.
  - Rodar a validação determinística dentro do banco para escala.
  - Colocar `CHECK (request_token_count >= 0 …)`.
- **Status:** COMPROVADO

### RT-006 — Importador: o timeout é de ociosidade, não total (envio gota a gota)
- **Categoria:** DoS / abuso de custo
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/repertoire/import/safe-fetch.ts:96-103,127`
- **Descrição:** `timeout: remaining` em `https.request` é o tempo máximo **sem atividade** no socket. O prazo de 8 s só é conferido entre saltos de redirecionamento. Um servidor que manda 1 byte a cada 7 s segura a requisição até o `maxDuration`, porque 1,5 MB nesse ritmo nunca termina.
- **Evidência** (`/tmp/rt/slow.mjs`, mesma opção do safe-fetch, servidor local mandando 1 byte por segundo):
  ```
  corpo recebido: 12 bytes em 12021 ms (prazo configurado: 3000 ms) -> timeout NÃO disparou
  ```
- **Recomendação:** criar um `setTimeout(() => req.destroy(new PageFetchError("timeout")), remaining)` absoluto por salto, ou usar `AbortSignal.timeout(remaining)` em `request`, e limpar no fim.
- **Status:** COMPROVADO (semântica do Node reproduzida isoladamente; não testado de ponta a ponta)

### RT-007 — Procedência e licença da música são autodeclaradas e podem ser forjadas
- **Categoria:** Integridade / conformidade de direitos autorais
- **Severidade:** LOW
- **Arquivo:linha:** `supabase/migrations/20261130000200_song_finder.sql:159-191` (`p_origin`, `p_source_type` vêm do cliente), `:195-197` (INSERT direto em `song_sources` com `permission_status` livre)
- **Descrição:** quem gerencia o repertório consegue registrar uma música protegida como `public_domain`, o que marca `redistribution_allowed = true` e dispensa a declaração de direito. Também consegue gravar `source_type='library'` ou uma fonte extra com `permission_status='licensed'`.
- **Evidência** (`/tmp/rt/rt_src.sql`):
  ```
   content_origin | redistribution_allowed | rights_confirmed_by | source_type | permission_status |        attribution
   public_domain  | t                      |                     | library     | public_domain     | Domínio público (forjado)
   public_domain  | t                      |                     | library     | licensed          | Licença forjada
  ```
- **Recomendação:**
  - `source_type in ('library','ai')` e `public_domain` só pelo servidor, conferido contra o catálogo.
  - Retirar o GRANT de INSERT direto em `song_sources`.
  - Exigir `rights_confirmed_by` mesmo para `public_domain` declarado pelo usuário.
- **Status:** COMPROVADO

### RT-008 — Webhook do Mercado Pago: sem janela de validade para `ts` e aceita manifesto sem `data.id`
- **Categoria:** Replay
- **Severidade:** LOW
- **Arquivo:linha:** `src/lib/payments/mercadopago-signature.ts:16-33`; `src/app/api/webhooks/mercadopago/route.ts:22-28` (o `dataId` usado pode vir do corpo, que não é assinado, quando a query não tem `data.id`)
- **Evidência** (`/tmp/rt/mp.ts`):
  ```
  assinatura antiga, sem data.id, aceita: true
  ```
- **Impacto:** baixo. O status sempre vem da API do provedor com a credencial da igreja, então o replay só força ressincronizações. Mesmo assim, uma assinatura capturada pode ser reaproveitada para sempre.
- **Recomendação:** rejeitar `ts` com mais de 5 min de diferença, exigir `data.id` na query e usar o mesmo `dataId` na assinatura e no processamento.
- **Status:** COMPROVADO (função)

### RT-009 — `/api/vitals` sem autenticação: inundação de logs
- **Categoria:** Abuso de custo
- **Severidade:** INFO
- **Arquivo:linha:** `src/app/api/vitals/route.ts:12-36`
- **Descrição:** a única defesa é o `sec-fetch-site`, que um cliente fora do navegador simplesmente omite. Cada POST válido grava uma linha nos logs de runtime.
- **Recomendação:** amostragem no cliente, regra de rate limit no Firewall da Vercel para `/api/vitals`, ou `navigator.sendBeacon` com BotID.
- **Status:** HIPÓTESE (estático)

### RT-010 — Limite de login por (IP, e-mail) sem teto por IP; o Auth recebe o IP do servidor
- **Categoria:** Força bruta / ponto único de falha
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/identity/actions.ts:20-23`; `src/lib/security/rate-limit.ts:7-11`
- **Descrição:**
  - A chave `login:${ip}:${email}` permite credential stuffing a partir de um único IP: 5 tentativas por minuto **para cada e-mail**, com e-mails ilimitados.
  - O `signInWithPassword` sai do servidor Vercel, então os limites por IP do próprio Supabase Auth valem para os IPs de saída da Vercel, que todos os usuários compartilham. Em pico isso pode bloquear o login de todo mundo.
  - O limite falha fechado em produção, então se o RPC `rate_limit_hit` cair, todos os logins são negados. É uma escolha consciente, mas é um ponto único de falha.
- **Recomendação:** criar mais uma chave `login-ip:${ip}` (ex.: 30/10 min) e uma `login-email:${email}` (ex.: 20/h), e avaliar o login pelo cliente do navegador ou repassar o IP real ao Auth.
- **Status:** HIPÓTESE (o comportamento do Auth gerenciado não foi testado)

### RT-011 — Pedido de entrada pelo link: notificação a todos os admins a cada novo pedido
- **Categoria:** Spam / abuso
- **Severidade:** LOW
- **Arquivo:linha:** `supabase/migrations/20261127000200_church_join_links.sql:102-141`
- **Descrição:** quem sai (`left`) ou é recusado pode pedir de novo direto pela RPC, sem o limite do app. Cada pedido notifica todos os admins com `dedupe` por segundo. O limite prático depende de a administração recusar o pedido de novo.
- **Status:** HIPÓTESE (não reproduzido em laço)

### RT-012 — CSP com `style-src 'unsafe-inline'`
- **Categoria:** Endurecimento
- **Severidade:** INFO
- **Arquivo:linha:** `src/proxy.ts:15`
- **Descrição:** a política de scripts é forte (`nonce` + `strict-dynamic`, sem `unsafe-inline`). Estilos inline continuam liberados, o que permite exfiltração por CSS só em cenário de injeção de HTML, e nenhum foi encontrado.
- **Status:** COMPROVADO (configuração)

---

## Ataques tentados que falharam (controles OK)

| Ataque | Resultado | Evidência |
|---|---|---|
| SSRF no importador com IP decimal, octal, hexa ou curto (`2130706433`, `0177.0.0.1`, `0x7f.1`, `127.1`) | Bloqueado: o WHATWG normaliza para `127.0.0.1` e `isPublicAddress` recusa | `/tmp/rt/ssrf.ts`: todos `BLOQUEADO` |
| IPv6 mapeado ou loopback (`[::ffff:127.0.0.1]`, `[::ffff:7f00:1]`, `[::1]`, `[64:ff9b::7f00:1]`, `[fd00::1]`), metadados `169.254.169.254`, CGNAT `100.64.0.1` | Bloqueado (só aceita unicast global `2000::/3`) | `/tmp/rt/ssrf.ts` |
| DNS rebinding / nome que resolve para 127.0.0.1 (`localhost.`) | O nome passa na regra textual, mas o `lookup` do socket (`guardedLookup`) valida **todos** os endereços no momento da conexão. Não há janela entre checagem e conexão, e cada redirecionamento é revalidado | `safe-fetch.ts:55-67,141-143` (estático) |
| `http://`, porta não 443, usuário e senha na URL | Recusado por `parseImportUrl` | `safe-fetch.ts:47` |
| Bomba de descompressão | Limite conferido sobre os bytes **descomprimidos** (1,5 MB) | `safe-fetch.ts:116-121` |
| ReDoS no token de acorde (`C(` + dígitos) | Linear: 0 ms com 24 dígitos | `/tmp/rt/redos.ts` |
| Execução de funções sensíveis por `anon` | Nenhuma função `public` executável por `anon`. `rate_limit_hit`, `claim_notification_deliveries`, `ai_repertoire_*` e `drop_push_subscription` só aceitam `service_role` | Consulta `has_function_privilege` no banco com os privilégios padrão do Supabase |
| `p_church` de outra igreja em RPCs SECURITY DEFINER (`church_directory`, `content_response_counts`, `review_pix_key_charge`, `rotate_church_join_link`, `ai_begin_assist_run`, `church_mercadopago_status`, `create_prayer_request`) | Todas conferem vínculo ou papel com `private.is_active_member` / `has_church_role` / `current_membership_id` sobre o `p_church` recebido | Leitura das funções |
| Aprovação dupla de contribuição pela chave Pix | `UPDATE … where status='pending'` + `on conflict (church_id, source_charge_id) do nothing` no livro-caixa garantem idempotência | `20261128000200…:87-93`, `20261129000100…:63` |
| Aceitar convite duas vezes ou em paralelo | `select … for update` + `accepted_at is null` + upsert condicionado ao status | `20261127000200…:144-166` |
| Corrida no rate limit | `INSERT … ON CONFLICT DO UPDATE … RETURNING` é atômico | `20261126000500…:231-243` |
| XSS armazenado por ChordPro, nomes, links | Não há `dangerouslySetInnerHTML` com dado do usuário (só JSON-LD estático escapado com `<`). `reference_url` e `source_url` exigem `^https://` no CHECK do banco. O React 19 bloqueia `javascript:` e a CSP sem `unsafe-inline` em `script-src` bloqueia a execução | `grep` em `src/`; CHECKs em `20261128000100…:6`, `20261130000200…:47` |
| Burlar o proxy com sufixo `.png` em rotas dinâmicas (`/palco/<id>.png`, `/biblia/joao/3.png`, `/entrar/<codigo>.png`) | Os parâmetros são validados de forma estrita (uuid, `^\d{1,3}$`, `^[A-Za-z0-9_-]{32,64}$`) e dão 404. O layout revalida com `getUser()` | Leitura das páginas |
| Injeção de prompt levando a ação | O cliente de IA não declara ferramentas (`client.ts`, “Nunca executa ferramentas”). A saída é parseada com zod e só gera rascunho; publicar exige ação humana e permissão no gatilho | `client.ts:72-82`, `assist.ts` |
| Enumeração de usuários no login, cadastro e recuperação de senha | Mensagens únicas (“E-mail ou senha incorretos.”, cadastro sempre `needsEmailConfirmation`, recuperação sempre `sent`). Diferença de tempo não medida | `identity/actions.ts:25,57,70` |
| Cache de páginas autenticadas | O proxy envia `cache-control: private, no-store` para `protected` e `unknown`, e todas as páginas são dinâmicas | `proxy.ts:53` |
| Cookie de igreja (`iq_church`) | `httpOnly`, `secure` em produção, `sameSite=lax`. Serve só como preferência: o vínculo é revalidado no banco a cada requisição | `churches/actions.ts:21-23`, `context.ts:68-75` |
| Leitura dos tokens do Mercado Pago pelo cliente | Sem GRANT, mais a política `using(false)` para `authenticated` | `20261128000200…:111-114` |
| Timing nos segredos do cron | `timingSafeEqual` com conferência de tamanho, e segredo com no mínimo 16 caracteres | `api/cron/*/route.ts` |

## Itens não cobertos ou limitações
- Não houve teste de ponta a ponta no navegador. O RT-002 foi comprovado na função e no código do router do Next.
- Não há GoTrue local, então as latências do Auth (PERF-002, RT-010) não foram medidas.
- A exposição da Data API em produção foi deduzida do uso do PostgREST pelo próprio servidor. A configuração `db_schemas` não aparece em `pg_db_role_setting`.
