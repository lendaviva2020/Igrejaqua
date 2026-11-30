# 08 — Relatório de QA e Testes (AGENT 07)

Auditoria forense somente leitura do repositório IGREJAQUA. Data da execução: 2026-11-30. Ambiente: contêiner Linux, Node com Next.js 16.4.6 (Turbopack), Vitest 5.1.2, Playwright 1.65 (com o Chrome do sistema em `/usr/bin/google-chrome`) e PostgreSQL 16 local em `/tmp:54329`.
Os logs brutos de cada comando ficaram fora do repositório, em `/tmp/iq-qa/*.log`.

## 1. Resumo

- **Tudo o que foi executado passou:** typecheck, lint, Vitest (377/377), build, testes SQL nos dois modos (8 arquivos, 31 migrations) e E2E pública (310 passaram e 10 foram pulados de propósito).
- **Não foram executados:** a cobertura do Vitest (o provider `@vitest/coverage-v8` não está instalado) e a suíte E2E autenticada `tests/stack`, que depende da pilha isolada e de um arquivo de ambiente bloqueado.
- **A suíte é boa no nível de unidade pura e de banco.** O isolamento entre igrejas e as regras de RLS estão bem cobertos em SQL, inclusive com uma verificação sistemática de que todas as tabelas têm RLS e política.
- **As lacunas estão na camada de integração do servidor:**
  - nenhuma Server Action (29 arquivos) é testada diretamente;
  - o handler do webhook do Mercado Pago e o `syncChargeFromProvider` não têm teste;
  - os testes E2E de webhook e cron aceitam `401 OU 503` e, na prática, só exercitam o caminho de "não configurado" (503).
- **O helper SQL `tests.denied` aceita qualquer erro como negação.** Por isso, uma negação pode passar pelo motivo errado (comprovado: ele aceita SQL inválido).
- **Não há CI.** Não existe `.github/`, e `npm run check` não inclui build, SQL nem E2E.

## 2. Scripts encontrados (`package.json`)

| Script | Comando |
|---|---|
| `typecheck` | `tsc --noEmit` |
| `lint` | `eslint .` |
| `test` | `vitest run` (inclui `tests/unit`, `tests/integration` (inexistente) e `tests/security`) |
| `build` | `next build` |
| `test:e2e` | `playwright test` (`playwright.config.ts`, `tests/e2e`, webServer `next start -p 3150`) |
| `test:sql` | `bash supabase/tests/run.sh` |
| `check` | `typecheck && lint && test` (sem build, SQL ou E2E) |
| `stack:up` | `bash tools/e2e-stack/start.sh` |
| `test:stack` | `playwright test --config playwright.stack.config.ts` (app em :3160) |
| `perf:bench` | Playwright de desempenho (fora do escopo) |

## 3. Tabela de execução

| Comando | Resultado | Números | Duração | Saída relevante |
|---|---|---|---|---|
| `npm run typecheck` | PASSOU | 0 erros | 2,6 s | saída vazia, exit 0 |
| `npm run lint` | PASSOU | 0 erros, 0 avisos | 15,8 s | `eslint .` sem saída, exit 0 |
| `npm test` | PASSOU | 42 arquivos, 377 testes, 0 falhas | 3,8 s | `Test Files 42 passed (42) / Tests 377 passed (377)` |
| `npx vitest run --coverage --coverage.reportsDirectory=/tmp/iq-coverage` | NÃO EXECUTADO (não disponível) | — | 0,6 s | `MISSING DEPENDENCY Cannot find dependency '@vitest/coverage-v8'`; não instalado, conforme as regras |
| `npm run build` | PASSOU | 38/38 páginas geradas, 0 avisos | 6,6 s | `✓ Compiled successfully in 1250ms`; `Finished TypeScript in 2.9s` (compilação incremental com `.next` já existente) |
| `PGHOST=/tmp PGPORT=54329 PGUSER=pgtest bash supabase/tests/run.sh` | PASSOU | 31 migrations, 8 arquivos de teste (≈188 `tests.eq` e ≈177 `tests.denied`) | 3,1 s | `TODOS OS TESTES SQL PASSARAM`; NOTICEs esperados: `pg_cron indisponível` (2 migrations) |
| `IQ_SUPABASE_DEFAULT_PRIVS=1 … run.sh` | PASSOU | idem | 2,8 s | `== privilégios padrão do Supabase ativados` … `TODOS OS TESTES SQL PASSARAM` |
| `IQ_E2E_CHROME=/usr/bin/google-chrome npx playwright test --output=/tmp/iq-qa/pw-results` (equivale a `npm run test:e2e`) | PASSOU | 320 casos: 310 passaram, 10 pulados, 0 falhas | 1 min 37 s | Os 10 pulados são `seo.spec.ts` no projeto mobile (`test.skip(({isMobile}) => isMobile, …)`, intencional). O webServer usa URL e chave Supabase fictícias da própria config, sem variável externa. |
| `npm run test:stack` (`tests/stack`) | NÃO EXECUTADO | — | — | Exige a pilha isolada no ar (`:3160` respondeu `000`), PostgREST em `/tmp/stack/bin` e o arquivo de ambiente bloqueado por política. Além disso, `tools/e2e-stack/start.sh` faz `pkill` e recria o banco `iq_e2e` (usado por outros agentes), o que é destrutivo para uma auditoria. |

Observação: o Chromium baixado pelo Playwright não existe (`~/.cache/ms-playwright` ausente). Por isso usei a variável `IQ_E2E_CHROME`, que a própria `playwright.config.ts` prevê. Nada foi contornado.

## 4. Análise de qualidade

### 4.1 Pontos fortes
- **SQL:** cobertura ampla de RLS, de isolamento entre igrejas e de regras de domínio:
  - leitura e escrita cross-tenant em músicas, comunicados, Pix, oração, presença, convites, famílias, caixa, chaves Pix, Mercado Pago, engajamento e Song Finder;
  - FKs compostas;
  - imutabilidade da auditoria;
  - estorno exigindo motivo;
  - último admin.

  Há testes sistemáticos para "todas as tabelas com RLS" e "toda tabela com política" (`100_rls_isolation_and_rules.sql:759-767`). Rodar com os privilégios padrão do Supabase (`01_supabase_default_privileges.sql`) garante que nenhuma proteção dependa da ausência de GRANT. É uma boa prática e passou nos dois modos.
- **Unidade:**
  - funções puras bem testadas: permissões (`can`/`assertCan`), assinatura HMAC, máquina de estados de cobrança, dinheiro em centavos, cliente de IA com retry e disjuntor, validadores determinísticos de IA, pseudonimização, entrega de notificações e redirecionamento seguro;
  - existe teste de paridade entre os enums do TS e do SQL;
  - os testes de schemas Zod cobrem `strict`, campos extras e normalização.
- **E2E pública:**
  - acessibilidade com axe;
  - responsividade em várias larguras;
  - alvos de toque de 24 px;
  - SEO;
  - guardas de rota protegida, redirecionando ao login com `next`.
- **Fragilidade:** quase não há dependência de horário. Nenhum `Date.now()` cru foi encontrado nas asserções de unidade; só `tests/stack/tour.spec.ts:42` usa `waitForTimeout(500)`.

### 4.2 Fraquezas
1. **Integração do servidor sem teste.** Os testes importam apenas schemas e helpers dos módulos. Nenhum importa `modules/*/actions.ts`, nenhum chama handlers de rota (`app/api/**/route.ts`) e não há `tests/integration` (a pasta está no include do Vitest, mas não existe). A autorização efetiva de cada Server Action (`resolveChurchContext` + `assertCan` + RPC) só é verificada indiretamente pelo banco (RLS) e por poucos fluxos da suíte stack, que não foi executada.
2. **Pagamentos.** Estão testados a assinatura, o status, o valor e o cliente HTTP com fetch simulado. Não estão testados:
   - o handler `POST /api/webhooks/mercadopago`;
   - `syncChargeFromProvider`, que trata `mismatch`, `not_connected`, idempotência e o caso em que um estado final não retrocede;
   - o callback OAuth (`/api/payments/mercadopago/callback`) em nível de rota.
3. **Asserções permissivas nos E2E de segredo:** `expect([401, 503])`. O ambiente E2E não define `CRON_SECRET` nem `MERCADOPAGO_WEBHOOK_SECRET`, então sempre cai em 503 e o ramo 401 nunca é provado.
4. **`tests.denied` genérico:** captura `when others`, sem checar SQLSTATE nem mensagem.
5. **Testes que dependem do estado do disco:** `tests/security/client-bundle.test.ts` verifica `.next/static`. Ele é pulado em silêncio num clone limpo e, quando `npm test` roda antes do `build`, verifica um build velho.
6. **Paridade TS↔SQL parcial:** só lê `create type ... as enum`; um `alter type ... add value` futuro escaparia. Hoje não existe nenhum (verificado), então isto é só um risco futuro.
7. **Sem relatório de cobertura e sem CI:** não há como medir regressão de cobertura nem garantir que as suítes rodem antes do push.

## 5. Matriz fluxo crítico × cobertura

| Fluxo crítico | Unidade (Vitest) | SQL (RLS/regras) | E2E pública | E2E stack (não executada) | Lacuna |
|---|---|---|---|---|---|
| Assinatura do webhook Mercado Pago | `tests/unit/pix-payments.test.ts:13-34` | — | `public-and-guards.spec.ts:130-137` (só 401/503 e 405) | — | sem teste do handler nem de janela de `ts` |
| Sincronizar cobrança pelo provedor (`syncChargeFromProvider`) | **nenhum** | transição de status pelo cliente negada (`100_…sql:254`) | — | — | **sem teste** |
| Criar cobrança Pix / chave Pix | `pix-payments.test.ts`, `pix-key.test.ts` | `150_payment_methods.sql` | — | `payments.spec.ts:12-61` | Server Action não testada diretamente |
| OAuth Mercado Pago (conectar/callback) | `payments-oauth.test.ts` (PKCE, cookie, cifra) | `150_…sql:109` | — | `payments.spec.ts:61` (retorno forjado) | rota de callback sem teste unitário |
| Financeiro (lançamento, estorno, resumo) | `finance-money.test.ts`, `finance-csv.test.ts` | `110_wave2.sql:160-190` | — | — | `finance/actions.ts` sem teste |
| Convites (token, aceite, reutilização) | `invite-token.test.ts` | `100_…sql:52-66, 520-540`; `120_join_links.sql` | — | `invite-links.spec.ts` | Server Action de convite sem teste |
| Permissões (RBAC) | `permissions.test.ts` | vários `tests.denied` por papel | guardas de rota | `menu.spec.ts:31` | Server Actions sem teste de autorização; 7 arquivos de actions não usam `assertCan`/`can` e confiam só na RPC/RLS (availability, churches, identity, notifications, prayer, rsvp, security) |
| IA (geração → validação → revisão → rascunho) | `ai-*.test.ts` (cliente, validadores, prompts, contexto) | `100_…sql:560-632`, `130_ai_repertoire.sql`, `160_…sql` | 401 sem login em `/api/ai/*` | — | rotas `/api/ai/schedule` e `/api/ai/runs` sem teste com sessão |
| Isolamento entre igrejas | — | extenso (ver 4.1) | — | — | coberto |
| Cron (entrega e repertório) | `notification-delivery.test.ts` (lógica) | retenção e entrega (`100_…sql:683`) | só 401/503 | — | caminho autorizado não testado |
| Exportação LGPD (`/api/me/export`) | — | `data_subject_requests` (`100_…sql:400-430`) | redireciona sem login | — | conteúdo exportado não testado |
| Validação de formulários | schemas Zod de praticamente todos os módulos | — | — | `payments.spec.ts:12`, `song-import.spec.ts:66-76` | ok |
| Persistência (salvar → reler) | — | via SQL | — | `payments.spec.ts`, `song-import.spec.ts` | depende da stack (não executada) |
| Segredos fora do bundle | `tests/security/client-bundle.test.ts` (18 casos) | — | — | — | pulado em clone sem `.next` |
| MFA de admin | `mfa-policy.test.ts` | — | `/mfa` exige login | `auth.setup.ts` (TOTP real) | ok |

## 6. Achados

### QA-001: `tests.denied` aceita qualquer erro e pode passar pelo motivo errado
- **Categoria:** Teste falso-positivo
- **Severidade:** HIGH
- **Arquivo:linha:** `supabase/tests/100_rls_isolation_and_rules.sql:13-21` (redefinido e reutilizado em `110`–`170`)
- **Descrição:** o helper captura `exception when others` e retorna sucesso. Erro de sintaxe, coluna renomeada, função inexistente ou variável psql não definida contam todos como "negado".
- **Evidência:** no banco descartável `iq_test`, `select tests.denied('prova', 'select coluna_inexistente from tabela_que_nao_existe')` retornou sem erro (log da sessão: "denied aceitou SQL inválido"). São 177 usos em 8 arquivos.
- **Impacto:** uma regressão de RLS pode ficar escondida se o SQL do teste quebrar, por exemplo depois de renomear uma coluna. O teste continua verde sem provar nada.
- **Recomendação:** criar `tests.denied(label, sql, sqlstate)` exigindo o SQLSTATE esperado (`42501` para privilégio/RLS, `23xxx` para restrição, `P0001` para gatilho) e rejeitar `42P01`/`42703`/`42883`.
- **Status:** COMPROVADO

### QA-002: handler do webhook e `syncChargeFromProvider` sem nenhum teste
- **Categoria:** Teste ausente (pagamentos)
- **Severidade:** HIGH
- **Arquivo:linha:** `src/app/api/webhooks/mercadopago/route.ts:16-42`, `src/modules/contributions/sync.ts:13-26`
- **Descrição:** nenhum teste cobre os ramos:
  - `mismatch` (valor ou referência divergentes);
  - `not_connected`;
  - `unknown_payment`;
  - idempotência e não-retrocesso aplicados de ponta a ponta;
  - o 500 que faz o provedor reenviar.
- **Evidência:** nenhum arquivo em `tests/` importa `contributions/sync` nem a rota (busca por imports `@/` nos testes); a E2E só cobre 401/503/405.
- **Impacto:** é o fluxo financeiro mais sensível e uma regressão nele não seria detectada.
- **Recomendação:** testes unitários de `syncChargeFromProvider` com `getPayment`, `findChargeByProviderPaymentId` e `applyProviderStatus` simulados, mais um teste do handler com assinatura válida e inválida.
- **Status:** COMPROVADO

### QA-003: webhook pega `data.id` do corpo sem assinatura e não verifica a idade de `ts`
- **Categoria:** Teste ausente / segurança
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/app/api/webhooks/mercadopago/route.ts:23` e `:28`; `src/lib/payments/mercadopago-signature.ts:29`
- **Descrição:**
  - Quando a query não traz `data.id`, a assinatura é validada sem o par `id:` (linha 28), mas o `dataId` usado vem do corpo (linha 23). Ou seja, o id processado não é coberto pelo HMAC.
  - O `ts` não é comparado com o relógio, então não há janela contra replay.
  - O teste `pix-payments.test.ts:19` ("omite pares ausentes") valida esse comportamento em vez de questioná-lo.
- **Evidência:** leitura do código e do teste.
- **Impacto:** o impacto prático é mitigado, porque o status vem da API do provedor com a credencial da igreja e o valor e a referência são conferidos. Ainda assim, é possível forçar consultas e sincronizações arbitrárias reaproveitando uma assinatura capturada.
- **Recomendação:** exigir `data.id` na query, usar o mesmo valor no HMAC e no processamento, rejeitar `ts` fora de uma janela (por exemplo, 5 min) e adicionar testes para os dois casos.
- **Status:** COMPROVADO (comportamento do código); impacto explorável é HIPÓTESE

### QA-004: E2E de webhook e cron aceitam `401 OU 503`, e o ramo 401 nunca é exercitado
- **Categoria:** Asserção permissiva
- **Severidade:** MEDIUM
- **Arquivo:linha:** `tests/e2e/public-and-guards.spec.ts:40, 43, 46, 132`
- **Descrição:** o webServer da E2E não define `CRON_SECRET` nem `MERCADOPAGO_WEBHOOK_SECRET` (`playwright.config.ts:24`), então as rotas devolvem sempre 503. Os testes chamados "segredo errado" e "assinatura" passam sem verificar a autenticação.
- **Evidência:** config do webServer com apenas as duas variáveis do Supabase; asserções `expect([401, 503]).toContain(...)`.
- **Impacto:** uma quebra no `timingSafeEqual` ou na verificação de assinatura não seria detectada.
- **Recomendação:** definir segredos de teste no `webServer.env` e exigir exatamente 401 para segredo ou assinatura errados, e 200 para os corretos.
- **Status:** COMPROVADO

### QA-005: Server Actions sem teste direto de autorização e validação
- **Categoria:** Teste ausente (permissões)
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/modules/*/actions.ts` (29 arquivos); por exemplo `src/modules/prayer/actions.ts:11-23`
- **Descrição:**
  - Nenhum teste importa um `actions.ts`.
  - 7 arquivos (availability, churches, identity, notifications, prayer, rsvp, security) não chamam `assertCan`/`can` e confiam só em RPC e RLS.
  - Os pontos que garantem que `church_id` venha do contexto e nunca do cliente, assim como o rate-limit e o mapeamento de erro, não têm teste.
- **Evidência:** a lista de imports dos testes não contém nenhum `actions` (só `ministries/actions-helpers`); `grep -L` mostrou os 7 arquivos sem verificação explícita.
- **Impacto:** a regra inegociável de "church_id nunca vem do cliente" não é verificada automaticamente na camada TS. A proteção depende inteiramente do banco (que, por sua vez, é bem testado).
- **Recomendação:** testes de integração em `tests/integration` (já previstos no include do Vitest) com o cliente Supabase simulado, verificando papel negado, payload com `churchId` forjado e validação.
- **Status:** COMPROVADO (ausência); risco de bug real é HIPÓTESE

### QA-006: teste de bundle depende de `.next` e é pulado em silêncio
- **Categoria:** Teste frágil / dependência de ordem
- **Severidade:** MEDIUM
- **Arquivo:linha:** `tests/security/client-bundle.test.ts:14`
- **Descrição:** `describe.skipIf(!existsSync(".next/static"))`. Num clone limpo, ou se `npm run check` rodar antes do build, o teste é pulado ou verifica artefatos antigos. O próprio `check` não roda `build`.
- **Evidência:** nesta auditoria, `npm test` rodou antes de `npm run build` e verificou o `.next` preexistente (18 casos passaram).
- **Impacto:** um vazamento de segredo no bundle pode passar despercebido.
- **Recomendação:** rodar esse teste depois do `build` (script próprio, por exemplo `test:bundle`) e falhar, em vez de pular, quando `.next` não existir nesse script.
- **Status:** COMPROVADO

### QA-007: não há CI nem cobertura mensurável
- **Categoria:** Processo
- **Severidade:** MEDIUM
- **Arquivo:linha:** raiz do repositório (`.github/` ausente); `package.json` (`check`)
- **Descrição:**
  - Não existe pipeline.
  - `check` cobre só typecheck, lint e unidade; SQL, build e E2E dependem de disciplina manual.
  - `@vitest/coverage-v8` não está instalado.
- **Evidência:** `ls .github` → inexistente; a tentativa de cobertura falhou com `MISSING DEPENDENCY`.
- **Impacto:** regressões em RLS e E2E só aparecem se alguém rodar manualmente; a cobertura é desconhecida.
- **Recomendação:** criar um workflow com typecheck, lint, test, build, test:sql (os dois modos) e test:e2e, e adicionar o provider de cobertura com um limiar mínimo.
- **Status:** COMPROVADO

### QA-008: suíte E2E autenticada não pôde ser executada e seu setup é destrutivo
- **Categoria:** Execução / ambiente
- **Severidade:** LOW
- **Arquivo:linha:** `tools/e2e-stack/start.sh:6-9`, `playwright.stack.config.ts`
- **Descrição:** `start.sh` mata processos (`pkill`) e recria o banco `iq_e2e`; também exige `/tmp/stack/bin/postgrest` e um arquivo de ambiente bloqueado. Os fluxos de persistência real (pagamentos, convites, importação) só são cobertos aqui.
- **Evidência:** `:3160` respondeu `000`; leitura do script.
- **Impacto:** nesta auditoria não há evidência de execução dos fluxos autenticados.
- **Recomendação:** isolar o banco por execução (nome aleatório) e documentar os pré-requisitos.
- **Status:** COMPROVADO (não executada)

### QA-009: paridade de enums só lê `create type`
- **Categoria:** Teste parcial
- **Severidade:** LOW
- **Arquivo:linha:** `tests/unit/permissions.test.ts:48`
- **Descrição:** a regex só captura `create type public.X as enum (...)`. Um `alter type ... add value` futuro deixaria o TS divergente sem falhar.
- **Evidência:** hoje não existe nenhum `alter type` desses enums (grep vazio), então ainda não há divergência.
- **Impacto:** risco futuro.
- **Recomendação:** consultar `pg_enum` num teste SQL, ou ampliar a regex.
- **Status:** COMPROVADO (limitação); divergência atual: inexistente

### QA-010: espera fixa na suíte stack
- **Categoria:** Teste frágil
- **Severidade:** LOW
- **Arquivo:linha:** `tests/stack/tour.spec.ts:42`
- **Descrição:** `page.waitForTimeout(500)` depende de tempo.
- **Evidência:** grep.
- **Impacto:** instabilidade em máquinas lentas.
- **Recomendação:** trocar por uma espera de estado (`expect(...).toBeVisible()` ou `waitForLoadState`).
- **Status:** COMPROVADO

### QA-011: pasta `tests/integration` referenciada, mas inexistente
- **Categoria:** Configuração
- **Severidade:** INFO
- **Arquivo:linha:** `vitest.config.ts:6`
- **Descrição:** o include aponta para `tests/integration/**`, que não existe. Isso confirma que a camada de integração está vazia (ver QA-005).
- **Evidência:** `ls tests/integration` → inexistente.
- **Impacto:** nenhum direto.
- **Recomendação:** criar a suíte ou remover o include.
- **Status:** COMPROVADO

## 7. Estado do git
Nenhum arquivo versionado foi alterado. Os artefatos ficaram em `/tmp/iq-qa/` (logs e `pw-results`) e em `.next/`, que está no `.gitignore`. O banco descartável `iq_test` foi recriado pelo próprio `run.sh`. O único arquivo novo deste agente é este relatório.
