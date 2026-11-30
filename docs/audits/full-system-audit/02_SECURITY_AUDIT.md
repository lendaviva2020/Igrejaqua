# 02 — Auditoria de Segurança (AGENT 01 — SECURITY AUDITOR)

Data: 2026-11-30 · Commit auditado: `339969f` (main) · Modo: somente leitura (nenhum arquivo do repositório alterado além deste relatório).

## 1. Resumo

O isolamento multi-tenant está sólido. Rodei os cenários de ataque num Postgres local descartável com as 31 migrations aplicadas e os privilégios padrão do Supabase simulados. Em todos eles, um usuário da igreja A não leu nem alterou dados da igreja B. Um membro comum também não executou nenhuma RPC administrativa, e `anon` não tem acesso a tabela nem a função. O estado de produção, conferido apenas por metadados (`pg_proc`, `pg_policies`, `information_schema`), bate com as migrations: nenhuma função de `public` é executável por `anon`, as funções de serviço só aceitam `service_role` e a RLS está habilitada nas 52 tabelas.

Os problemas estão em regras de **escalonamento dentro da mesma igreja** e na **aplicação do MFA**:

| Severidade | Quantidade |
|---|---|
| CRITICAL | 0 |
| HIGH | 2 |
| MEDIUM | 2 |
| LOW | 6 |
| INFO | 4 |

Achados mais graves:
1. **SEC-001 (HIGH, COMPROVADO)**: quem tem só `manage_members` num ministério assume todas as permissões de outra pessoa (inclusive `manage_ministry` e `publish_schedule`). Basta trocar `ministry_memberships.membership_id`, o que contorna a trava anti-escalada `ministry_permissions_guard`. Também não fica registro em auditoria.
2. **SEC-002 (HIGH, COMPROVADO no banco)**: o MFA obrigatório do admin só existe na camada Next.js (`resolveChurchContext`). Nenhuma política RLS nem RPC confere `aal`. Com a senha de um admin (sessão aal1), dá para chamar o PostgREST direto com a chave publicável e trocar a chave Pix, confirmar contribuições, alterar papéis, ler o financeiro etc.
3. **SEC-003 (MEDIUM, COMPROVADO)**: a "validação determinística" da IA de escala pode ser forjada pelo próprio usuário, porque `ai_finish_run` aceita `status='validated'` e um `validation_report` arbitrário vindos do cliente.
4. **SEC-004 (MEDIUM, HIPÓTESE)**: login, cadastro e MFA passam pelo servidor. O limite de tentativas da aplicação é por (IP, e-mail) e o MFA não tem limite próprio. O rate limit do Supabase Auth enxerga o IP da Vercel, o que deixa a porta aberta a password spraying e a negação de serviço compartilhada.
5. **SEC-005 (LOW, COMPROVADO)**: a tabela inteira tem `GRANT UPDATE` em `churches`, `church_memberships` e `profiles`. Isso deixa alterar colunas fora do formulário (`created_by`, `status` da igreja, `joined_at`, `invited_by`, `deleted_at`).

## 2. Metodologia (comandos realmente executados)

1. **Leitura integral** de `src/proxy.ts`, `src/lib/supabase/*`, `src/lib/auth/*`, `src/lib/permissions/*`, `src/lib/security/*` e `src/lib/payments/*`, de todas as 9 rotas em `src/app/api/**` e das 31 migrations (`supabase/migrations/*.sql`). As 28 arquivos de Server Actions foram mapeados função a função.
2. **Mapeamento automático de Server Actions sem sessão**: um script `awk` que lista toda `export async function` sem `resolveChurchContext(`/`requireUser(`/`getUser(`. O resultado foi só `identity/actions.ts`: `signIn`, `signUp`, `requestPasswordReset`, `signInWithGoogle`, `setSignupIntent`, `signOut` e `switchAccount`, todas públicas por natureza ou dependentes da sessão do próprio Supabase.
3. **Buscas**: `grep` por `getSession`, `dangerouslySetInnerHTML`, `innerHTML`, `eval(`, `fetch(`, `createSupabaseAdminClient`, `href={` dinâmico, `aal` nas migrations e `console.error` com dados.
4. **Metadados de produção** (somente leitura, via `mcp__Supabase__execute_sql`, projeto `edduufmfnxyjexenttlq`). Nenhuma linha de tabela de pessoas foi lida.
   - `pg_proc` + `has_function_privilege('anon'|'authenticated')` para todas as funções de `public` e `private`.
   - `information_schema.role_table_grants` e `column_privileges`, `relrowsecurity`, contagem de `pg_policies`.
   - `has_schema_privilege('anon','private','usage')` (resultado: `false`), `storage.buckets` (nenhum bucket) e `pg_roles.rolconfig`.
   - As políticas de `ministry_memberships` e as colunas com UPDATE para `authenticated` (base do SEC-001).
5. **Testes dinâmicos no Postgres LOCAL** (`PGHOST=/tmp PGPORT=54329 PGUSER=pgtest`):
   - Criei o banco descartável `iq_sec_audit` e apliquei `00_supabase_shim.sql`, `01_supabase_default_privileges.sql` (privilégios padrão do Supabase) e as 31 migrations em ordem.
   - Os scripts de ataque ficaram fora do repositório, no scratchpad (`setup.sql`, `attack1.sql`, `attack2.sql`, `attack3.sql`). Eles usam `tests.login(uid,email)` + `set role authenticated|anon`, no mesmo padrão de `supabase/tests/100_*.sql`.
   - Cenário montado: Igreja A com Admin A1, Membro A2, A3 (só `manage_members` no Louvor), A4 (`manage_ministry`, `publish_schedule`, `manage_schedule`, `manage_content`, `manage_repertoire`) e A5 (membro comum). Igreja B com Admin B1, lançamentos financeiros, cobrança Pix, chave Pix e link de entrada.
   - O banco foi apagado ao final (`drop database iq_sec_audit`).
6. **Teste do filtro SSRF**: rodei `isPublicAddress` (`address-guard.ts`, cópia em `/tmp`) no Node 22 com endereços maliciosos.
7. **Não executados**: testes contra o Supabase Auth real (GoTrue), contra o deploy Vercel e contra o Mercado Pago. Também não executei `npm run test:sql`, porque o objetivo era ataque e não regressão. As configurações do Auth no painel (confirmação de e-mail, rate limits, MFA) não foram lidas.

## 3. Tabela de achados

| ID | Título | Categoria | Severidade | Status |
|---|---|---|---|---|
| SEC-001 | Troca de `ministry_memberships.membership_id` transfere permissões e contorna a anti-escalada | Escalonamento de privilégio / RLS | HIGH | COMPROVADO |
| SEC-002 | MFA do admin só na aplicação; RLS/RPC aceitam sessão aal1 direto no PostgREST | Autenticação / MFA bypass | HIGH | COMPROVADO (parte banco) |
| SEC-003 | `ai_finish_run` aceita resultado "validated" forjado pelo cliente | Integridade / bypass de validação | MEDIUM | COMPROVADO |
| SEC-004 | Rate limit de login por (IP,e-mail); MFA sem limite; Supabase vê só o IP da Vercel | Força bruta / DoS | MEDIUM | HIPÓTESE |
| SEC-005 | GRANT UPDATE de tabela inteira em `churches`, `church_memberships` e `profiles` | Autorização por coluna | LOW | COMPROVADO |
| SEC-006 | Membro cria `pix_charges` direto pela API, sem o rate limit da action | Abuso / integridade | LOW | COMPROVADO |
| SEC-007 | `save_push_subscription` permite tomar endpoint de outro usuário | IDOR | LOW | COMPROVADO |
| SEC-008 | `ministry_memberships` sem trigger de auditoria | Auditoria | LOW | COMPROVADO |
| SEC-009 | Webhook Mercado Pago sem janela de tempo (replay) | Webhook | LOW | COMPROVADO (código) |
| SEC-010 | CSP com `style-src 'unsafe-inline'` | Cabeçalhos | LOW | COMPROVADO (código) |
| SEC-011 | Funções de `private` executáveis por PUBLIC (defesa em profundidade) | Grants | INFO | COMPROVADO (metadados) |
| SEC-012 | Exceção do `memberships_guard` controlada por GUC de sessão `iq.self_join_request` | Design de guarda | INFO | Análise |
| SEC-013 | Chave Pix completa (inclusive CPF) legível por todo membro ativo | Privacidade (LGPD) | INFO | COMPROVADO (política) |
| SEC-014 | Aceite de convite depende do claim `email` do JWT e da confirmação de e-mail no Auth | Escalonamento (convite) | INFO | HIPÓTESE |

---

## 4. Achados detalhados

### SEC-001 — Troca de `membership_id` em `ministry_memberships` transfere permissões (bypass da anti-escalada)
- **Categoria:** escalonamento de privilégio / RLS.
- **Severidade:** HIGH.
- **Arquivo e linha:**
  - `supabase/migrations/20261126000600_rls_policies_grants.sql:18-21` (`grant select, insert, update, delete on … public.ministry_memberships`, tabela inteira) e `:75-77` (`mm_update`).
  - `supabase/migrations/20261126000300_ministries_availability.sql:47-58` (as permissões pendem de `ministry_membership_id`) e `:96-131` (a guarda existe só em `ministry_permissions`).
- **Descrição técnica:** As permissões granulares ficam presas à linha de `ministry_memberships` (via `ministry_permissions.ministry_membership_id`), não à pessoa. A política `mm_update` só exige `manage_members` no ministério, antes e depois da alteração, e o GRANT de UPDATE cobre todas as colunas, inclusive `membership_id`. A trigger `ministry_memberships_guard` só confere se o novo vínculo está ativo. Resultado: quem gerencia integrantes pode reapontar a linha de outra pessoa (com todas as permissões dela) para si mesmo ou para um comparsa. Isso anula a regra "não concede permissão que não possui / não concede a si mesmo" de `ministry_permissions_guard`.
- **Evidência (saída real, banco local):**
  ```
  A3 tem publish_schedule ANTES? | f
  A3 tem manage_ministry ANTES?  | f
  [A3 concede manage_ministry a si (guarda)] NEGADO: não é permitido conceder permissões a si mesmo (42501)
  [A3 UPDATE swap membership_id] EXECUTOU (linhas=2)
  A3 tem publish_schedule DEPOIS? | t
  A3 tem manage_ministry DEPOIS?  | t
  A3 tem manage_content DEPOIS?   | t
  A5 (comparsa) tem manage_members DEPOIS? | t
  a3@a.test | {manage_ministry,publish_schedule,manage_schedule,manage_content,manage_repertoire}
  ```
  Produção (metadados): o UPDATE de `authenticated` em `ministry_memberships` cobre `active,church_id,created_at,id,instruments,membership_id,ministry_id,role,…`. `mm_update` é `has_ministry_permission(church_id, ministry_id, 'manage_members')` no USING e no WITH CHECK.
- **Como reproduzir:**
  1. Como usuário com só `manage_members` no ministério M, chamar via PostgREST (ou SQL como `authenticated`):
     `update ministry_memberships set membership_id = case when id=<linha_do_pastor> then <meu_membership> else <membership_comparsa> end where id in (<minha_linha>,<linha_do_pastor>)`
  2. A variante simples, sem troca, também funciona: `update … set membership_id=<comparsa> where id=<linha_do_pastor>`.
- **Impacto:** Escalonamento horizontal dentro da igreja. Um coordenador de integrantes vira gestor completo do ministério: publica escala (`publish_schedule`), concede permissões (`manage_ministry`), publica comunicados do ministério e modera pedidos de oração do ministério. A pessoa original perde o vínculo sem aviso, e o histórico de escalas (`event_lineup`) da linha passa a apontar para outra pessoa. Não atravessa igrejas: a FK composta mantém `church_id`.
- **Causa provável:** O GRANT UPDATE cobre a tabela inteira e falta uma regra de imutabilidade de `membership_id` (e de `church_id`/`ministry_id`) em `ministry_memberships`, como já existe em `church_memberships` e `event_lineup`.
- **Recomendação:** Criar uma migration nova que:
  - troque o GRANT por colunas (`revoke update … ; grant update (role, active, instruments, voice_part, vocal_range_low, vocal_range_high)`);
  - torne `church_id`, `ministry_id` e `membership_id` imutáveis na trigger `ministry_memberships_guard` (`raise 42501` se mudarem);
  - venha com teste pgTAP do cenário acima.
- **Dependências da correção:** `updateMinistryMemberAction` (`src/modules/ministries/member-actions.ts`) só atualiza `role/active/instruments/voice_part`, então não é afetada. Conferir se outra tela edita a extensão vocal.
- **Status:** COMPROVADO.

### SEC-002 — MFA obrigatório do admin aplicado só na camada Next.js
- **Categoria:** autenticação / MFA bypass.
- **Severidade:** HIGH.
- **Arquivo e linha:**
  - `src/lib/auth/context.ts:101-113` (o gate `mfaGate` só dentro de `resolveChurchContext`).
  - `src/lib/auth/mfa-policy.ts`.
  - Migrations: `grep -rn "aal" supabase/migrations` → nenhuma ocorrência.
  - `src/app/api/ai/schedule/route.ts` e `src/app/api/ai/runs/[runId]/route.ts` usam só `getUser()`, sem gate de MFA.
- **Descrição técnica:** O desafio TOTP (aal2) do admin é imposto por redirect nas páginas e Server Actions que passam por `resolveChurchContext`. O banco autoriza só por `auth.uid()` + `church_memberships.role`. A URL do Supabase e a chave publicável são públicas (`NEXT_PUBLIC_*`), e quem tem e-mail e senha de um admin obtém um access token aal1 direto no GoTrue (`/auth/v1/token?grant_type=password`). Com esse token, o PostgREST aceita todas as operações de admin.
- **Evidência:**
  - Nenhuma política nem função confere `auth.jwt()->>'aal'` (grep vazio).
  - No banco local, as RPCs administrativas aceitaram um JWT simulado só com `sub`/`email` (sem `aal`). Exemplos: `set_church_ai`, `review_pix_key_charge`, `rotate_church_join_link`, `update church_memberships`, `upsert church_pix_keys`. O setup do teste roda `create_church` e operações de admin assim.
  - As rotas `/api/ai/*` chamam `supabase.auth.getUser()` e seguem sem `getVerifiedAssurance`.
- **Como reproduzir (não executado contra produção):**
  1. `POST https://<projeto>.supabase.co/auth/v1/token?grant_type=password` com e-mail/senha do admin e o cabeçalho `apikey: <publishable>`. O token devolvido tem `aal: aal1`.
  2. Com `Authorization: Bearer <token>`: `POST /rest/v1/church_pix_keys` (upsert com a chave do atacante), `POST /rest/v1/rpc/review_pix_key_charge`, `PATCH /rest/v1/church_memberships?id=eq.…` (`role=admin`) e `GET /rest/v1/finance_entries`.
- **Impacto:** O segundo fator, exigido justamente para proteger as finanças, não protege contra senha vazada. Um atacante pode desviar ofertas (trocar a chave Pix; mitigado só pelo aviso aos admins), aprovar contribuições falsas no livro-caixa, promover contas e ler dados pessoais (visitantes, famílias, auditoria).
- **Causa provável:** O MFA foi projetado como política de UI. O RLS não foi estendido para exigir `aal2` dos admins.
- **Recomendação:** Criar o helper `private.has_church_role_mfa(p_church, roles)`, que exige `(auth.jwt()->>'aal') = 'aal2'` quando o papel é `admin` e o usuário tem fator verificado (`auth.mfa_factors`). Usá-lo nas políticas e RPCs de escrita de admin (ou em todas as de admin, como política RESTRICTIVE `as restrictive for all … using (not private.is_admin_without_aal2(church_id))`). Aplicar o mesmo gate às rotas `/api/ai/*`. Adicionar testes pgTAP com claim `aal`.
- **Dependências da correção:** O shim de testes (`auth.jwt()`) precisa expor `aal`. Os fluxos de cadastro de MFA (`/mfa/configurar`) precisam continuar funcionando em aal1. Os jobs com `service_role` não são afetados.
- **Status:** COMPROVADO na parte do banco (RLS/RPC sem `aal`, reproduzido localmente). O passo GoTrue → PostgREST com token real não foi executado (não acessei produção).

### SEC-003 — `ai_finish_run` aceita relatório "validated" forjado pelo cliente
- **Categoria:** integridade / bypass da validação determinística da IA.
- **Severidade:** MEDIUM.
- **Arquivo e linha:**
  - `supabase/migrations/20261126001400_ai_engine.sql:31-50` (`ai_finish_run`, executável por `authenticated`) e `:52-80` (`ai_accept_schedule_run` lê `validation_report->'accepted'`).
  - Chamada em `src/lib/ai/orchestrator.ts:84-85` com a sessão do usuário.
- **Descrição técnica:** O fluxo obrigatório é `geração → validação determinística (servidor) → revisão → rascunho`. Mas `ai_finish_run` é uma RPC pública: o solicitante pode passar `p_status='validated'` e qualquer `p_report`, sem passar por `validateSchedule`. Ela também não revalida `manage_schedule` nem a IA ligada. Depois, `ai_accept_schedule_run` transforma o relatório forjado em linhas `event_lineup` com `source='ai'`.
- **Evidência:**
  ```
  [finish forjado] EXECUTOU (linhas=1)
  [accept run forjado] EXECUTOU (linhas=1)
   status | source | function
   draft  | ai     | Violão
  ```
- **Como reproduzir:**
  1. `select ai_begin_schedule_run(<sessão>,'v1','d')`.
  2. `select ai_finish_run(<run>,'validated','fake',0,0,'{}','{"accepted":[{"ministry_membership_id":"…","function":"X"}]}')`.
  3. `select ai_accept_schedule_run(<run>)`.
- **Impacto:** Limitado. Quem consegue isso já tem `manage_schedule` e poderia inserir escalas manualmente, e a trigger `event_lineup_guard` reaplica R-07 a R-10. Ainda assim, o registro de IA (`ai_generation_runs`) deixa de ser confiável como evidência de validação (`model`, tokens e `raw_output` são livres), e a trilha "IA validada" pode ser falsificada.
- **Causa provável:** A finalização é gravada com o cliente do usuário em vez do servidor.
- **Recomendação:** Executar `ai_finish_run` só com `service_role` (revogar de `authenticated`) e gravar o resultado no servidor depois de `validateSchedule`. Outra opção é revalidar em `ai_accept_schedule_run` cada item contra as regras.
- **Dependências da correção:** `src/lib/ai/orchestrator.ts` (passar a usar o cliente admin, que hoje é proibido pela lista fechada do SECURITY §6; ajustar a documentação).
- **Status:** COMPROVADO.

### SEC-004 — Limites de tentativa de login/MFA insuficientes e IP do servidor compartilhado
- **Categoria:** força bruta / disponibilidade.
- **Severidade:** MEDIUM.
- **Arquivo e linha:**
  - `src/modules/identity/actions.ts:21`: a chave `login:${fp}:${email}` vale 5 tentativas por minuto por par (IP, e-mail).
  - `src/modules/security/actions.ts:45-57`: `verifyMfaChallengeAction` e `confirmTotpEnrollmentAction` não chamam `allow()`.
  - `src/lib/security/rate-limit.ts:8-12`: o fingerprint vem de `x-forwarded-for`.
- **Descrição técnica:**
  - O limite por (IP, e-mail) não segura password spraying: um IP pode tentar 5 senhas por minuto em cada e-mail, sem limite global. Também não há limite por e-mail independente de IP (ataque distribuído).
  - O desafio TOTP não tem limite na aplicação.
  - Como `signInWithPassword` e `mfa.verify` partem do servidor, os rate limits por IP do Supabase Auth contam o IP de saída da Vercel, e não o do atacante. Ou não protegem por atacante, ou bloqueiam todos os usuários de uma vez (DoS).
- **Evidência:** Trechos citados acima. Não verifiquei as configurações reais de rate limit do Auth no painel.
- **Como reproduzir (não executado):** disparar `signInAction` com várias senhas para e-mails diferentes a partir de um IP; disparar `verifyMfaChallengeAction` em sequência com uma sessão aal1.
- **Impacto:** Mais chance de comprometer contas (agravada pelo SEC-002) e risco de bloqueio geral de login.
- **Causa provável:** Limite desenhado só por par (IP, e-mail).
- **Recomendação:** Somar limites por e-mail (ex.: 10 por hora) e por IP (ex.: 30 por 10 min). Adicionar `allow('mfa:'+userId, 5, 300)` nas actions de MFA. Avaliar o envio do IP real ao Auth: o cabeçalho `x-forwarded-for` com o `sb-` header, ou o login no cliente com captcha do Supabase.
- **Dependências da correção:** `rate_limit_hit` (já existe).
- **Status:** HIPÓTESE (o impacto prático depende da configuração do Auth, que não foi lida).

### SEC-005 — GRANT UPDATE de tabela inteira em `churches`, `church_memberships` e `profiles`
- **Categoria:** autorização por coluna.
- **Severidade:** LOW.
- **Arquivo e linha:** `supabase/migrations/20261126000600_rls_policies_grants.sql:17` (`grant select, update on public.profiles, public.churches, public.church_settings, public.church_memberships to authenticated`). Os `grant update (colunas)` das linhas 27-29 ficam sem efeito. Só `church_settings` foi corrigida depois (`…001500_ai_consent.sql:27-28`).
- **Descrição técnica:** Em produção, `authenticated` tem UPDATE em todas as colunas dessas tabelas, confirmado em `column_privileges`. Um admin pode alterar `churches.created_by`, `churches.status` (suspender a própria igreja trava todo mundo de forma irreversível pela aplicação, porque `has_church_role` exige igreja ativa), `church_memberships.joined_at`/`invited_by`. Um usuário pode alterar o próprio `profiles.deleted_at` (o que o esconde do `church_directory`) e `created_at`.
- **Evidência:**
  ```
  [admin update churches.created_by] EXECUTOU (linhas=1)
  [admin update memberships.joined_at/invited_by] EXECUTOU (linhas=1)
  [membro update profiles.deleted_at (próprio)] EXECUTOU (linhas=1)
  ```
- **Como reproduzir:** `PATCH /rest/v1/churches?id=eq.<minha>` com `{"status":"suspended"}` ou `{"created_by":"<outro>"}`.
- **Impacto:** Integridade de metadados e trilha de autoria; autobloqueio da igreja por um admin (malicioso ou com conta comprometida via SEC-002).
- **Causa provável:** O GRANT de tabela foi feito antes dos GRANTs por coluna.
- **Recomendação:** Criar uma migration com `revoke update on public.churches, public.church_memberships, public.profiles from authenticated;` e reaplicar só as colunas pretendidas.
- **Dependências da correção:** Conferir as actions que atualizam essas tabelas (`settings/actions.ts`, `members/actions.ts`). Todas usam colunas já previstas.
- **Status:** COMPROVADO.

### SEC-006 — Criação de `pix_charges` direto pela API, sem rate limit
- **Categoria:** abuso / integridade de dados.
- **Severidade:** LOW.
- **Arquivo e linha:** `supabase/migrations/20261126001100_pix_charges.sql:33-41`; `src/modules/contributions/actions.ts` (o limite de 5 por hora fica só na action).
- **Descrição técnica:** O `grant insert (church_id, membership_id, purpose, amount_cents)` com a política `pix_insert` deixa qualquer membro criar cobranças pendentes ilimitadas, com `provider='mercadopago'` padrão e sem QR. Elas aparecem na lista da tesouraria. A aprovação não é possível: `review_pix_key_charge` exige `provider='pix_key'`, e o status não pode ser escrito.
- **Evidência:** `[insert 50 pix_charges] EXECUTOU (linhas=50)`.
- **Impacto:** Poluição da lista de contribuições e da auditoria (DoS leve de tesouraria).
- **Recomendação:** Revogar INSERT de `authenticated` e criar a cobrança por RPC `security definer` com limite, ou via `service_role` na própria action.
- **Dependências da correção:** `createPixChargeAction`.
- **Status:** COMPROVADO.

### SEC-007 — `save_push_subscription` sobrescreve endpoint de outro usuário
- **Categoria:** IDOR.
- **Severidade:** LOW.
- **Arquivo e linha:** `supabase/migrations/20261126001700_push_subscription_fns.sql:11-13` (`on conflict (endpoint) do update set user_id = v_actor, …`).
- **Descrição técnica:** Quem conhece a URL de endpoint de outra pessoa toma posse da inscrição. A vítima para de receber push e o atacante passa a mandar as próprias notificações para o navegador dela, cifradas com as chaves do atacante.
- **Evidência:** `[A2 sobrescreve endpoint de A1] EXECUTOU (linhas=1)` → `dono do endpoint agora | a2@a.test`.
- **Impacto:** Baixo, porque o endpoint é um segredo difícil de obter. O comportamento é intencional para aparelho compartilhado.
- **Recomendação:** Só reatribuir se o `auth`/`p256dh` enviado coincidir com o armazenado. Caso contrário, recusar.
- **Status:** COMPROVADO.

### SEC-008 — `ministry_memberships` sem auditoria
- **Categoria:** auditoria.
- **Severidade:** LOW.
- **Arquivo e linha:** `supabase/migrations/20261126000500_community_audit_privacy.sql:178-193`: as triggers `trg_audit_*` existem para `church_memberships`, `ministry_permissions` etc., mas não para `ministry_memberships`.
- **Descrição técnica:** A escalada do SEC-001 e a inclusão ou remoção de pessoas em ministérios não deixam rastro em `audit_logs`. No teste, as últimas entradas de auditoria eram só os `insert` de `ministry_permissions` do setup.
- **Recomendação:** `create trigger trg_audit_ministry_memberships after insert or update or delete … execute function private.audit_row_change();`.
- **Status:** COMPROVADO.

### SEC-009 — Webhook do Mercado Pago sem janela de tempo
- **Categoria:** webhook / replay.
- **Severidade:** LOW.
- **Arquivo e linha:** `src/lib/payments/mercadopago-signature.ts:16-33`; `src/app/api/webhooks/mercadopago/route.ts:21-35`.
- **Descrição técnica:**
  - O HMAC é verificado em tempo constante, mas `ts` não é comparado com o relógio, então uma notificação capturada pode ser reenviada indefinidamente.
  - Se a URL vier sem `data.id`, o id usado vem do corpo e não entra no manifesto assinado. Ainda assim não dá para forjar sem o segredo.
  - O impacto é mínimo porque `syncChargeFromProvider` reconsulta a API com a credencial da igreja, confere `external_reference` e valor, e só avança estados (`canTransition`).
- **Recomendação:** Rejeitar `|now − ts| > 5 min` e exigir `data.id` na query quando `type=payment`.
- **Status:** COMPROVADO (análise de código; não reproduzido contra o provedor).

### SEC-010 — CSP com `style-src 'unsafe-inline'`
- **Categoria:** cabeçalhos / XSS (defesa em profundidade).
- **Severidade:** LOW.
- **Arquivo e linha:** `src/proxy.ts:14`.
- **Descrição técnica:** O script usa nonce + `strict-dynamic` (bom). Já o estilo inline liberado permite injeção de CSS caso exista um vetor de HTML. Não encontrei esse vetor.
- **Recomendação:** Avaliar estilos com nonce/hash quando viável.
- **Status:** COMPROVADO (código).

### SEC-011 — Funções de `private` executáveis por PUBLIC
- **Categoria:** grants (defesa em profundidade).
- **Severidade:** INFO.
- **Evidência (produção):** `has_function_privilege('anon', …)` é `true` em `private.has_ministry_permission`, `is_unavailable_on`, `is_cell_leader`, `memberships_guard` e outras. Hoje isso não é explorável: `anon` não tem `USAGE` no schema `private` (`has_schema_privilege = false`) e `private` não é exposto pelo PostgREST. `authenticated` tem USAGE e pode chamar `private.is_unavailable_on(church, membership, dia)`, que não confere vínculo, mas só por SQL direto, e não pela API.
- **Recomendação:** `alter default privileges in schema private revoke execute on functions from public;` e um `revoke … from public` nas funções existentes, mantendo os grants explícitos.
- **Status:** COMPROVADO (metadados).

### SEC-012 — Exceção da guarda de vínculos por GUC `iq.self_join_request`
- **Categoria:** design de guarda.
- **Severidade:** INFO.
- **Arquivo e linha:** `supabase/migrations/20261127000200_church_join_links.sql:30-35`.
- **Descrição técnica:** A guarda confia em `current_setting('iq.self_join_request')`. Pelo PostgREST não é possível definir esse GUC, e mesmo com ele a exceção só permite voltar a `pending/member` e ainda depende da política `memberships_update_admin`. Por isso não é explorável hoje, mas é frágil se algum dia surgir uma função que execute `set_config` com entrada do usuário.
- **Recomendação:** Preferir uma flag de transação em tabela temporária ou checar `pg_trigger_depth()` + chamada a partir da função.
- **Status:** análise (não explorável).

### SEC-013 — Chave Pix completa legível por todo membro
- **Categoria:** privacidade (LGPD).
- **Severidade:** INFO.
- **Arquivo e linha:** `supabase/migrations/20261128000200_church_payment_methods.sql:40` (`pixkey_select … using (private.is_active_member(church_id))`).
- **Descrição técnica:** É uma decisão documentada (o BR Code já contém a chave), mas quando a chave é o CPF de um pastor, todo membro lê o CPF completo pela API. A tela mascara.
- **Recomendação:** Expor só via RPC mascarada e gerar o BR Code no servidor.
- **Status:** COMPROVADO (política).

### SEC-014 — Aceite de convite depende do claim `email` e da confirmação de e-mail
- **Categoria:** escalonamento via convite.
- **Severidade:** INFO.
- **Arquivo e linha:** `supabase/migrations/20261127000200_church_join_links.sql:145-170` (`accept_invitation` compara com `auth.jwt()->>'email'`).
- **Descrição técnica:** Se a confirmação de e-mail estiver desligada no Supabase Auth, quem receber ou interceptar um link de convite de admin para um e-mail sem conta pode se cadastrar com esse e-mail e aceitar. Pelo código (`needsEmailConfirmation: true` em `signUpAction`), a confirmação parece ligada.
- **Recomendação:** Confirmar no painel (Auth → Email → Confirm email) e/ou checar `email_confirmed_at` na função.
- **Status:** HIPÓTESE (configuração do Auth não lida).

---

## 5. Verificado e OK (com evidência)

**Isolamento entre igrejas (cenário 1)**
- Como membro de A, todas as contagens da igreja B deram 0: `churches`, `church_memberships`, `finance_entries`, `pix_charges`, `church_pix_keys`, `events`, `church_join_links`, `audit_logs`, `church_directory(B)`, `church_mercadopago_status(B)` e `finance_month_summary(B)`.
- As RPCs com `p_church`/ids de B foram negadas: `church_engagement_overview`, `set_church_ai`, `review_pix_key_charge`, `rotate/disable_church_join_link`, `publish_due_content`, `create_prayer_request`, `ai_begin_assist_run`, `ai_begin_schedule_run`, `get_ministry_availability`, `create_event`, `add_event_session`.
- Inserts em B (`pix_charges`, `church_pix_keys`) foram negados pela RLS, e updates (`church_memberships`, `church_pix_keys`) afetaram 0 linhas.

**Membro comum contra funções administrativas (cenários 2 e 5)**
- Negados: `set_church_ai`, `review_pix_key_charge`, `church_engagement_overview` e `rotate_church_join_link`.
- `update church_memberships` do próprio papel e do papel de outro afetaram 0 linhas.
- `update pix_charges.status` falhou com `permission denied`. `delete finance_entries` também, e `insert finance_entries` foi barrado.
- `insert audit_logs` falhou com `permission denied`. `update church_settings.ai_enabled` também (GRANT por coluna).
- Negados ainda: `insert ministries`, `church_invitations`, leitura de `church_mercadopago_accounts`, `rate_limit_hit`, `claim_notification_deliveries`, `ai_repertoire_context` e `ai_repertoire_record`.
- O membro vê 0 `pix_charges` de terceiros e 0 `finance_entries`.

**Anon**
- Todas as tabelas dão `permission denied` e as RPCs (`create_church`, `request_church_join`, `accept_invitation`, `church_directory`) estão sem EXECUTE.
- O schema `private` não é acessível.
- Em produção, nenhuma função de `public` é executável por `anon`, e as 52 tabelas têm `relrowsecurity = true` e nenhum GRANT para `anon`.

**Anti-escalada direta**
- `ministry_permissions_guard` bloqueou a autoconcessão ("não é permitido conceder permissões a si mesmo").
- `memberships_guard` cobre o próprio papel, o último admin e o último owner (código e testes existentes).

**Auditoria e livro-caixa**
- `audit_logs` é append-only (trigger + sem GRANT de escrita).
- `finance_entries` é imutável, só estornável (trigger `finance_entry_guard` + GRANT por coluna).
- O status de `pix_charges` só é escrito por `service_role` ou RPC de admin.

**Autenticação**
- Todo o código de servidor usa `getUser()`/`getClaims()`; nenhum `getSession()` em uso.
- `proxy.ts` revalida a sessão (`getUser`) e redireciona as rotas protegidas. Um teste garante que toda rota está classificada.
- O cookie `iq_church` é só preferência: `resolveChurchContext` revalida o vínculo ativo no banco a cada requisição, e `switchChurchAction` exige vínculo. É `httpOnly`, `SameSite=lax` e `secure` em produção.
- Sessão expirada: `requireUser` redireciona para `/login`, as rotas de API devolvem `UNAUTHENTICATED`/401 e a RLS nega sem JWT.

**Segredos**
- `src/lib/supabase/admin.ts` tem `import "server-only"`. O cliente admin só aparece em módulos `server-only`: `provider-writes`, `mp-accounts-store`, `delivery-store`, `ai-store`, `rate-limit`.
- `NEXT_PUBLIC_*` contém só a URL e a chave publicável. `serverEnv()` recusa execução no navegador.
- Os tokens do Mercado Pago ficam cifrados com AES-256-GCM (IV de 12 bytes aleatório, tag verificada) e a tabela nega `authenticated` (sem GRANT + política `false`).
- Os logs não incluem tokens nem códigos.

**OAuth do Mercado Pago**
- `state` de 24 bytes aleatórios comparado em tempo constante, PKCE S256 (verifier de 48 bytes).
- Cookie `httpOnly` e `lax`, com path restrito e 10 minutos de validade.
- O callback confere a mesma pessoa, a mesma igreja e `finance.manage`.

**Cron**
- `CRON_SECRET` com no mínimo 16 caracteres, comparação `timingSafeEqual` e 503 se ausente.

**Rate limit**
- Fail-closed em produção (`return process.env.NODE_ENV !== "production"` no `catch`).
- O IP é guardado como hash (LGPD).

**SSRF**
- `safe-fetch.ts` aceita só https/443 sem credenciais e valida o IP no `lookup` do socket (anti DNS rebinding). Revalida a cada redirecionamento (máx. 3), com limite de 8 s e 1,5 MB.
- Teste: `127.0.0.1`, `::ffff:127.0.0.1`, `::ffff:7f00:1`, `169.254.169.254`, `::ffff:a9fe:a9fe`, `fd00::1`, `64:ff9b::a9fe:a9fe`, `2002:a9fe:a9fe::1`, `0.0.0.0` e `[::1]` deram todos `false`; `8.8.8.8` e `2606:4700::1111` deram `true`.
- O fetch do Mercado Pago só usa ids numéricos validados (`/^\d{1,20}$/`) e de cobranças existentes.

**XSS**
- O único `dangerouslySetInnerHTML` é o JSON-LD com escape de `<`, `>` e `&` (`serializeJsonLd`). O QR é SVG gerado sem `innerHTML`.
- Comunicados (`body_md`) são renderizados como texto puro.
- `reference_url` e `song_sources.source_url` têm CHECK `^https://` no banco. `link_path` de notificações passa por `safeNextPath`.

**CSRF**
- As Server Actions contam com a checagem de Origin do Next.
- As rotas POST `/api/ai/*` exigem `content-type: application/json` (força preflight CORS).
- `/api/vitals` recusa `sec-fetch-site: cross-site`. Não há cabeçalhos CORS permissivos.

**Cabeçalhos de segurança**
- CSP com nonce + `strict-dynamic`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'` e `form-action 'self'`.
- HSTS com preload, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy` e `Permissions-Policy`.

**Open redirect**
- `safeNextPath` bloqueia `//`, `\`, esquemas e caracteres de controle.

**SQL injection**
- Não há `execute` dinâmico com entrada do usuário nas migrations. O único `format(... %I)` está no DO de habilitar a RLS.
- O cliente usa o query builder/RPC do supabase-js (parametrizado).

**Uploads / storage**
- Não existem buckets (`storage.buckets` vazio) nem upload de arquivos, então o cenário 6 (arquivos privados) não se aplica.

**Webhook**
- HMAC-SHA256 em tempo constante, e o corpo nunca é confiado: o status vem da API do provedor, com conferência de `external_reference` + valor e transições monotônicas idempotentes.

## 6. Limitações
- Não testei contra o Supabase Auth real, contra o deploy na Vercel nem contra o Mercado Pago.
- As configurações do painel do Supabase Auth (confirmação de e-mail, rate limits, MFA) não foram lidas.
- O comportamento real de `pg_cron` não foi testado.
- O conteúdo de prompts de IA (prompt injection) não foi avaliado além do fato de a IA ser consultiva.
