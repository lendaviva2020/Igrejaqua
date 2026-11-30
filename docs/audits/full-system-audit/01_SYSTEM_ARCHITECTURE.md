# 01 — Arquitetura Real do Sistema (IGREJAQUA)

> Agente 06 (Architecture & Business Logic Auditor) — auditoria forense **somente leitura**.
> Data: 2026-11-30. Commit analisado: `339969f` (feat(repertório): Smart Song Finder & Chord Library).
> Método: leitura direta do código, `grep`/`find` e um detector de ciclos de import (script Python sobre os 291 arquivos `.ts/.tsx` de `src/`). `docs/ARCHITECTURE.md`, `docs/DOMAIN_RULES.md`, `docs/GATES/*` e relatórios anteriores foram tratados apenas como "o que se afirma". Nenhum build/teste foi executado por este agente.

---

## 1. Visão geral

| Item | Valor real (verificado) |
|---|---|
| Tipo | Monólito modular Next.js 16 (App Router) + Supabase (Postgres/Auth), multi-tenant por `church_id` |
| Runtime | `next@^16.4.6`, `react@^19.3.1`, `typescript@^6.0.3`, `zod@^4.6.7`, `@supabase/ssr@^0.12.7`, `@supabase/supabase-js@^2.119.2` |
| Linhas de TS/TSX em `src/` | ~16,3 mil (291 arquivos) |
| Módulos de domínio (`src/modules/*`) | 23 |
| Páginas (`page.tsx`) | 36 · Route Handlers (`route.ts`): 11 |
| Server Actions exportadas (arquivos `"use server"`) | 96 |
| Migrations SQL | 31 (`supabase/migrations`, 2026-11-26 → 2026-11-30) |
| Tabelas `public.*` | 52 |
| Testes | 41 unit (Vitest) · 5 E2E (`tests/e2e`) · 8 specs de stack (`tests/stack`) · 10 suítes SQL (`supabase/tests`) · 1 teste de bundle (`tests/security`) |
| CI/CD | **Não existe** `.github/`, nem outro pipeline versionado. `vercel.json` só fixa região `pdx1` (sem `crons`). |
| Ciclos de import (nível de arquivo) | **0** (detector próprio, ver §7) |

---

## 2. Estrutura de diretórios (real)

```
/ (raiz)
├── CLAUDE.md, AGENTS.md, README.md, .env.example, skills-lock.json, .graphifyignore
├── package.json / package-lock.json         scripts: dev, build, typecheck, lint, test, test:e2e, test:sql, check, stack:up, test:stack, perf:bench
├── next.config.ts        cabeçalhos de segurança (HSTS, XFO, nosniff…); comentário ainda cita src/middleware.ts
├── vercel.json           { regions: ["pdx1"] } — sem crons
├── tsconfig.json, eslint.config.mjs, postcss.config.mjs, vitest.config.ts
├── playwright.config.ts, playwright.stack.config.ts
├── .claude/skills/       skills do projeto (vercel-*, web-design-guidelines, frontend-design, skill-creator)
├── docs/                 ARCHITECTURE, DATABASE, RBAC, SECURITY, DOMAIN_RULES, AI_ENGINE, UX_DESIGN, API_CONTRACTS,
│                         ER_DIAGRAM, E2E_STACK, HOMOLOGATION, SONG_FINDER, TEST_STRATEGY, IMPLEMENTATION_ROADMAP,
│                         ADR/ (0001–0009), GATES/, performance/, seo/, brand/, audits/
├── public/               ativos estáticos, sw.js, manifest
├── supabase/
│   ├── migrations/       31 arquivos .sql (schema, RLS, funções, triggers, pg_cron opcional)
│   └── tests/            00–170 *.sql (pgTAP-like) + run.sh
├── tests/
│   ├── unit/             41 arquivos Vitest
│   ├── e2e/              a11y, public-and-guards, pwa, responsive, seo
│   ├── stack/            auth.setup, invite-links, library, menu, payments, song-import, tour (+ helpers)
│   └── security/         client-bundle.test.ts (segredos fora do bundle do cliente)
├── tools/
│   ├── e2e-stack/        stack local (Postgres+PostgREST+servidor Auth fake): start.sh, setup-db.sh, db-setup.sql, seed.ts, server.ts, totp.ts, compose-shots.ts
│   ├── library/          build-worshipcommons.ts (gera o catálogo JSON da Biblioteca aberta)
│   ├── perf/             latency-proxy, navigation.bench, config Playwright de performance
│   └── supabase/         auth-emails.ts (templates de e-mail do Auth)
└── src/
    ├── proxy.ts          "middleware" do Next 16: CSP com nonce, refresh de sessão (getUser), redireciona /login, noindex
    ├── app/              rotas (ver §4)
    ├── components/       ai, auth, bible, engagement, layout, marketing, music, perf, pwa, security, shared, ui
    ├── lib/              infraestrutura transversal (ver §5)
    └── modules/          domínio (ver §3)
```

---

## 3. Módulos de domínio (`src/modules/*`)

Padrão predominante: `schemas.ts` (zod) · `queries.ts` (leitura, server) · `actions.ts` (`"use server"`, Result<T>).

| Módulo | Arquivos | Responsabilidade | Tabelas principais |
|---|---|---|---|
| `identity` | actions, schemas | login/cadastro/Google/recuperação/troca de conta | `auth.users`, `profiles` |
| `churches` | actions, join-code | criar igreja, aceitar convite, entrar por link, trocar igreja (cookie `iq_church`) | `churches`, `church_memberships`, `church_join_links`, `church_invitations` |
| `members` | actions, queries, schemas, token | convites (token+hash), link geral, aprovar pedidos, papel/status | `church_memberships`, `church_invitations`, `church_join_links` |
| `ministries` | actions, actions-helpers, member-actions, member-queries, member-schemas, queries | ministérios, integrantes, funções, permissões | `ministries`, `ministry_memberships`, `ministry_permissions` |
| `availability` | actions, date-range, queries, schemas | indisponibilidades | `unavailabilities` |
| `events` | actions, queries, schemas | criar evento e sessões (só criação) | `events`, `event_sessions` |
| `schedules` | actions, queries, schemas | escala (lineup): incluir, remover/cancelar, publicar, responder | `event_lineup` |
| `setlists` | actions, queries, schemas | setlist da sessão: incluir, remover, mover | `event_setlist` |
| `repertoire` | actions, library-actions, library-org-actions, finder-actions, ai-actions, ai-drafts, ai-store, queries, schemas, library-filter, `import/*` (7), `sources/*` (3), `library/catalog.ts` + `worshipcommons.json` (2,0 MB) | músicas, versão padrão, cifra ChordPro, Biblioteca aberta, Smart Song Finder, favoritos/coleções, rascunhos de repertório por IA | `songs`, `song_versions`, `song_sources`, `song_imports`, `song_favorites`, `song_collections`, `song_collection_items` |
| `rsvp` | actions, queries, schemas | presença prevista por sessão | `event_rsvps` |
| `attendance` | actions, queries, schemas | check-in (self/leader/qr) | `attendance_records` |
| `content` | actions, queries, schemas | comunicados/devocionais, publicação agendada, "eu vou" | `announcements_and_devotionals`, `content_responses` |
| `engagement` | math, queries | indicadores do painel | (leituras) |
| `prayer` | actions, queries, schemas | pedidos de oração, "estou orando", moderação | `prayer_requests`, `prayer_request_authors`, `prayer_interactions` |
| `notifications` | actions, queries, preferences, delivery-store | in-app, preferências, push, fila de entrega | `notifications`, `notification_preferences`, `push_subscriptions`, `notification_deliveries` |
| `contributions` | actions, settings-actions, sync, provider-writes, mp-accounts-store, payment-method, queries, schemas | Pix (chave da igreja ou Mercado Pago da igreja), webhook, estorno | `pix_charges`, `church_pix_keys`, `church_mercadopago_accounts` |
| `finance` | actions, queries, schemas, csv, money | livro-caixa, categorias, CSV | `finance_categories`, `finance_entries` |
| `families` | actions, queries, schemas | famílias e dependentes | `families`, `family_members` |
| `visitors` | actions, queries, schemas | visitantes e acompanhamentos | `visitors`, `visit_followups` |
| `cells` | actions, queries, schemas | células, integrantes, reuniões, presença | `cell_groups`, `cell_members`, `cell_meetings`, `cell_meeting_attendance` |
| `settings` | actions, queries, schemas | perfil, igreja, LGPD (DSR), IA on/off + consentimento | `profiles`, `churches`, `church_settings`, `data_subject_requests`, `consent_records` |
| `security` | actions, queries, schemas | MFA TOTP | Supabase Auth MFA |
| `ai-assist` | actions, tones | IA auxiliar: rascunho de comunicado, explicação bíblica, insights pastorais, cifra com IA | `ai_generation_runs` (via RPC `ai_begin_assist_run`) |

---

## 4. Rotas (`src/app/**`)

### 4.1 Grupos de rota

| Grupo | Rotas | Observação |
|---|---|---|
| `(marketing)` | `/`, `/privacidade`, `/termos`, `/offline` | indexáveis (exceto offline) |
| `(auth)` | `/login`, `/cadastro`, `/recuperar-senha`, `/redefinir-senha`, `/mfa`, `/mfa/configurar`, `/callback` (route) | |
| `(onboarding)` | `/selecionar-igreja`, `/entrar/[codigo]` | |
| `(app)` (layout com `resolveChurchContext` + AppShell) | `/dashboard`, `/notificacoes`, `/agenda`, `/agenda/[eventId]`, `/repertorio`, `/repertorio/[songId]`, `/repertorio/biblioteca`, `/ministerios`, `/ministerios/[ministryId]`, `/disponibilidade`, `/oracao`, `/comunicados`, `/celulas`, `/celulas/[cellId]`, `/familias`, `/visitantes`, `/membros`, `/biblia`, `/biblia/[livro]/[capitulo]`, `/contribuir`, `/contribuir/[chargeId]`, `/financeiro`, `/financeiro/exportar` (route CSV), `/configuracoes` | |
| `(stage)` | `/palco/[versionId]` | modo palco (por versão de música) |
| raiz | `robots.ts`, `sitemap.ts`, `not-found.tsx` | |

### 4.2 Route Handlers (API)

| Rota | Autenticação | Função |
|---|---|---|
| `POST /api/ai/schedule` | `auth.getUser()` + rate limit | sugestão de escala por IA (registra run, não cria escala) |
| `POST /api/ai/runs/[runId]` | `auth.getUser()` | aceitar (cria **rascunho** de escala) / descartar |
| `GET\|POST /api/cron/deliver` | `Bearer CRON_SECRET` (timingSafeEqual) | fila de e-mail/push |
| `GET\|POST /api/cron/repertoire` | `Bearer CRON_SECRET` | job diário de rascunhos de repertório por IA |
| `GET /api/me/export` | sessão | exportação LGPD do titular |
| `GET /api/payments/mercadopago/connect` · `/callback` | sessão + cookie OAuth | conectar conta MP da igreja |
| `POST /api/webhooks/mercadopago` | assinatura `x-signature` | sincroniza status consultando a API do provedor |
| `POST /api/vitals` | — | Web Vitals |

Nenhuma rota usa `getSession()`; `src/lib/auth/assurance.ts` usa `getClaims()` apenas para o nível AAL.

### 4.3 Menu × rotas

`src/components/layout/navigation.ts` é a fonte única do menu. Rotas sem item próprio no menu, mas alcançáveis por link interno: `/repertorio/biblioteca` (botão em `/repertorio`), `/palco/[versionId]` (setlist e página da música), `/contribuir/[chargeId]`, `/financeiro/exportar`, detalhes `[id]`. Não foi encontrada página órfã (sem nenhum caminho de navegação).

---

## 5. Bibliotecas transversais (`src/lib/*`)

| Lib | Conteúdo | Depende de |
|---|---|---|
| `supabase/` | `server.ts` (cliente SSR com cookies), `admin.ts` (`import 'server-only'`, service role), `proxy-session.ts` (getUser no proxy) | `lib/env` |
| `auth/` | `context.ts` (`requireUser`, `resolveChurchContext`, `listMyChurches`), `assurance.ts` (AAL via getClaims), `mfa-policy.ts` | `lib/permissions`, `lib/supabase` |
| `permissions/` | `capabilities.ts` (RBAC `can()`), `visibility.ts` (visibilidade de membro comum) | — |
| `ai/` | client DeepSeek/AI Gateway, circuit-breaker, orchestrator (escala), repertoire (job), assist, collectors, prompts, schemas, validators determinísticos, pseudonymize | `lib/chords`, `lib/music-theory`, `lib/security`, `lib/supabase`, **`modules/ai-assist` (tipo)** |
| `payments/` | Mercado Pago (API, OAuth, assinatura, cripto de token), Pix BR Code, status | — |
| `notifications/` | config, deliver (worker), email (Resend), push (web-push) | `lib/app-url` |
| `chords/`, `music-theory/` | ChordPro e transposição | — |
| `security/` | rate-limit (service role), safe-redirect | `lib/supabase` |
| `bible/`, `datetime/`, `seo/`, `perf/`, `utils/`, `env.ts`, `result.ts`, `site.ts`, `app-url*.ts` | utilitários | — |

**Uso de service role** (`createSupabaseAdminClient`) restrito a: `modules/contributions/provider-writes.ts`, `modules/contributions/mp-accounts-store.ts`, `modules/notifications/delivery-store.ts`, `modules/repertoire/ai-store.ts`, `lib/security/rate-limit.ts`.

---

## 6. Banco de dados (a partir das migrations)

RLS: a migration `20261126000600` faz `enable row level security` em **todas** as tabelas existentes em `public` (laço dinâmico); as migrations posteriores habilitam explicitamente nas tabelas novas. Não usa `FORCE` (helpers `SECURITY DEFINER` em `private`).

| Domínio | Tabelas | Migration de origem |
|---|---|---|
| Identidade/tenancy | `profiles`, `churches`, `church_memberships`, `church_settings`, `church_invitations`, `church_join_links` | 0002, 20261127000200 |
| Ministérios | `ministries`, `ministry_memberships`, `ministry_permissions`, `unavailabilities` | 0003 |
| Música | `songs`, `song_versions`, `song_sources`, `song_imports`, `song_favorites`, `song_collections`, `song_collection_items` | 0004, 20261130000200 |
| Agenda/escala | `events`, `event_sessions`, `event_lineup`, `event_setlist`, `event_rsvps`, `attendance_records` | 0004 |
| IA | `ai_generation_runs` | 0004 (+0014, 20261127000300, 20261129000200, 20261130000100) |
| Comunidade | `announcements_and_devotionals`, `content_responses`, `prayer_requests`, `prayer_request_authors`, `prayer_interactions` | 0005, 20261129000200 |
| Notificações | `notifications`, `notification_preferences`, `push_subscriptions`, `notification_deliveries` | 0005, 0016 |
| Contribuições | `contributions` (**legada, sem uso no código**), `pix_charges`, `church_pix_keys`, `church_mercadopago_accounts` | 0005, 0011, 20261128000200 |
| Financeiro | `finance_categories`, `finance_entries` (+ `source_charge_id`) | 0018, 20261129000100 |
| Onda 2 | `families`, `family_members`, `visitors`, `visit_followups`, `cell_groups`, `cell_members`, `cell_meetings`, `cell_meeting_attendance` | 0018 |
| Plataforma/LGPD | `audit_logs`, `data_subject_requests`, `consent_records`, `rate_limit_buckets`, `idempotency_keys` | 0005 |

Tabelas sem `church_id` (esperado, globais ou por usuário): `profiles`, `churches` (é o tenant), `push_subscriptions` (por usuário), `rate_limit_buckets`, `idempotency_keys`. Tabelas-raiz (`songs`, `events`, `ministries`, `contributions`, `notifications`…) referenciam `churches(id)` por FK simples; tabelas-filhas usam FKs compostas `(church_id, id)`.

Lógica de negócio no banco (principais): `private.event_lineup_guard` (R-07..R-11: transições, publicação, indisponibilidade, sobreposição), `create_song`, `create_event`/`add_event_session`, `add_to_setlist`/`reorder_setlist`, `request_church_join`/`accept_invitation`, `review_pix_key_charge`, `sync_contribution_finance` (contribuição aprovada → lançamento), triggers `private.notify*`, `enqueue_notification_deliveries`, `publish_due_content`, `run_retention`, funções `ai_*`.

Agendamentos no banco: `pg_cron` **opcional** (`igrejaqua-publish-due-content` a cada minuto; `igrejaqua-retention` 03:17). Se a extensão não existir, a migration só emite `notice`.

---

## 7. Mapa de dependências entre módulos

Levantado com `grep -rhoE 'from "@/modules/[a-z-]+'` e `'from "@/lib/[a-z-]+'` por pasta, mais um detector de ciclos em nível de arquivo (resolve `@/` e caminhos relativos). Resultado: **0 ciclos** em 291 arquivos.

### 7.1 Módulo → módulo (únicas arestas existentes)

```mermaid
graph LR
  ai-assist --> engagement
  ai-assist --> events
  ai-assist --> repertoire
  engagement --> content
  lib_ai[lib/ai/prompts/assist.ts] -. import type .-> ai-assist
  ai-assist --> lib_ai2[lib/ai/*]
```

Os outros 19 módulos não importam nenhum outro módulo: dependem só de `lib/*`. A integração entre domínios acontece **nas páginas** (`src/app/**`), que compõem consultas de vários módulos, e **no banco** (FKs, triggers e RPCs).

### 7.2 Módulo → lib

| Módulo | libs |
|---|---|
| ai-assist | ai, auth, bible, permissions, result |
| attendance, cells, content, events, families, ministries, schedules, setlists, visitors | auth, permissions, result, supabase |
| availability, rsvp, security | auth, result, supabase |
| churches, prayer | auth, result, security, supabase |
| contributions | app-url, auth, payments, permissions, result, security, supabase |
| finance | auth, payments, permissions, result, supabase |
| identity | app-url, auth, result, security, site, supabase |
| members | app-url, auth, permissions, result, security, supabase |
| notifications | auth, notifications, result, supabase |
| repertoire | ai, auth, chords, permissions, result, security, supabase |
| settings | ai, auth, permissions, result, security, supabase |
| engagement | supabase |

### 7.3 Página → módulos (composição na camada de UI)

`/agenda/[eventId]/page.tsx` é o maior ponto de composição: importa `events`, `ministries`, `schedules`, `rsvp`, `setlists`, `attendance`, `repertoire` (ai-drafts), `settings` + `components/ai/*`. A página do Palco importa `repertoire/queries` e `repertoire/schemas`; o formulário de música importa `repertoire/import/chord-sheet` indiretamente pelos componentes.

---

## 8. Fluxos de execução ponta a ponta

### 8.1 Login → contexto de igreja → página

```mermaid
sequenceDiagram
  participant B as Navegador
  participant P as src/proxy.ts
  participant L as (app)/layout.tsx
  participant C as lib/auth/context.ts
  participant DB as Supabase (RLS)
  B->>P: GET /agenda
  P->>DB: auth.getUser() (updateSession)
  alt sem usuário e rota protegida
    P-->>B: 302 /login?next=/agenda
  end
  P->>L: request + CSP nonce
  L->>C: resolveChurchContext() (React cache)
  C->>DB: getUser → church_memberships(status=active)
  C->>C: cookie iq_church é só preferência; 0 vínculos→/selecionar-igreja
  par
    C->>DB: getClaims (AAL) se admin
  and
    C->>DB: ministry_memberships + ministry_permissions
  end
  C-->>L: AuthContext {userId, churchId, membershipId, role, ministryPermissions}
  L->>L: buildNavigation(ctx) / página chama can(ctx, ...)
```

Admin sem TOTP → `/mfa/configurar`; com TOTP e AAL1 → `/mfa`.

### 8.2 Evento → sessão → escala → publicação → notificação → resposta

```mermaid
flowchart TD
  A[createEventAction<br/>can event.manage] -->|rpc create_event<br/>status=scheduled + sessão 'Principal'| B[(events / event_sessions)]
  B --> C[addSessionAction → rpc add_event_session]
  C --> D[addLineupAction<br/>can schedule.edit ministryId]
  D -->|insert draft| E[(event_lineup)]
  E -->|trigger event_lineup_guard| G{ativo? indisponível?<br/>sobreposição?}
  G -- erro --> X[23514 / 23P01 ao usuário]
  G -- ok --> E
  AI[POST /api/ai/schedule] -->|orchestrator: coleta → LLM → validação determinística| R[(ai_generation_runs)]
  R -->|POST /api/ai/runs/id accept<br/>ai_accept_* cria DRAFT| E
  E --> P[publishLineupAction<br/>can schedule.publish] -->|update draft→published<br/>guard exige publish_schedule| E
  E -->|trigger notify_lineup_published| N[(notifications)]
  N -->|enqueue_notification_deliveries| Q[(notification_deliveries)]
  Q -->|/api/cron/deliver agendado externamente| M[E-mail Resend / Web Push]
  E --> S[respondLineupAction<br/>RLS lineup_update_own] -->|confirmed / declined| E
```

Não há ação para editar, cancelar, concluir ou excluir evento/sessão (ver 07, ARCH-001).

### 8.3 Música → versão → setlist → Palco

```mermaid
flowchart LR
  subgraph Entrada
    F1[Formulário manual<br/>createSongAction]
    F2[Smart Song Finder<br/>findSongByLinkAction / searchSongsAction<br/>só revisão, não grava]
    F3[Biblioteca aberta<br/>addLibrarySongAction]
    F4[Cifra com IA<br/>draftChordsAction → updateVersionChordsAction]
  end
  F2 -->|preenche formulário| F1
  F1 -->|rpc create_song| S[(songs + song_versions 'Padrão' published + song_sources)]
  F3 -->|rpc create_song origin=public_domain| S
  F4 -->|update chordpro| S
  S -->|listPublishedVersionOptions<br/>is_default & published| SL[addToSetlistAction → rpc add_to_setlist]
  CR[/api/cron/repertoire<br/>IA gera rascunho/] --> D[(ai_generation_runs kind=repertoire)]
  D -->|acceptRepertoireDraftAction<br/>ai_accept_repertoire_run| SL
  SL --> T[(event_setlist)]
  T -->|link /palco/versionId?tom=target_key| PA[Palco: transposição server-side]
  S -->|Abrir no Palco| PA
```

### 8.4 Contribuição Pix → webhook → financeiro

```mermaid
sequenceDiagram
  participant U as Membro
  participant A as createPixChargeAction
  participant DB as pix_charges
  participant MP as Mercado Pago (conta da igreja)
  participant W as /api/webhooks/mercadopago
  participant F as finance_entries
  U->>A: valor + finalidade
  A->>A: resolvePaymentMethod (none | pix_key | mercadopago)
  A->>DB: insert pending (RLS)
  alt chave Pix da igreja
    A->>DB: attachStaticPix (service role): BR Code + txid
    Note over DB: fica pending até a administração<br/>reviewPixKeyChargeAction (rpc review_pix_key_charge)
  else Mercado Pago
    A->>MP: createPixPayment (expira em 30 min)
    A->>DB: attachProviderPayment (service role)
    MP->>W: notificação (assinada)
    W->>MP: getPayment (credencial da igreja)
    W->>DB: applyProviderStatus (otimista, from→to)
  end
  DB->>F: trigger sync_contribution_finance (approved→entrada; refunded→estorno)
  DB->>DB: trigger notify_admins_contribution_approved
```

### 8.5 Convite / link → pedido → aprovação

```mermaid
flowchart TD
  I1[inviteMemberAction<br/>token em claro devolvido 1x, hash no banco<br/>SEM envio de e-mail] --> L1[Admin compartilha o link]
  I2[rotateJoinLinkAction<br/>rpc rotate_church_join_link] --> L2[Link geral /entrar/codigo]
  L1 --> J[joinWithCodeAction]
  L2 --> J
  J -->|rpc request_church_join| P[(church_memberships status=pending)]
  P -->|trigger notifica admins 'membros'| N[(notifications)]
  J -->|fallback rpc accept_invitation| A[(membership active + papel do convite)]
  P --> D[decideJoinRequestAction<br/>pending→active / left]
  D -. sem notificação ao solicitante .-> X[fim]
```

---

## 9. Configurações e variáveis de ambiente

`.env.example` declara: Supabase público (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`), URL pública (`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_URL`), segredos de servidor (`SUPABASE_SERVICE_ROLE_KEY`, `DEEPSEEK_API_KEY`, `AI_GATEWAY_API_KEY`, `CRON_SECRET`, `MERCADOPAGO_CLIENT_SECRET`, `MERCADOPAGO_WEBHOOK_SECRET`, `MERCADOPAGO_TOKEN_KEY`, `RESEND_API_KEY`, `VAPID_PRIVATE_KEY`), chaves de IA/modelo, flags (`AI_DISABLED`, `NEXT_PUBLIC_AUTH_GOOGLE`) e identidade pública da landing.

Cabeçalhos: `next.config.ts` (estáticos) + `src/proxy.ts` (CSP com nonce, `x-robots-tag`, `cache-control: private, no-store` em rotas protegidas).

---

## 10. Testes e CI/CD

| Camada | Local | Execução |
|---|---|---|
| Unit | `tests/unit/*.test.ts` (41) | `npm test` (Vitest) — inclui paridade de enums TS×SQL em `permissions.test.ts` (lê as migrations) |
| SQL | `supabase/tests/*.sql` (10) | `npm run test:sql` (`run.sh`, Postgres local) |
| E2E | `tests/e2e/*` (5) | `npm run test:e2e` (Playwright) |
| Stack | `tests/stack/*` (8) | `npm run stack:up` + `npm run test:stack` |
| Perf | `tools/perf` | `npm run perf:bench` |

**CI/CD:** não existe `.github/workflows` nem outro arquivo de pipeline. `npm run check` = typecheck + lint + unit (não inclui SQL, E2E nem build). O CLAUDE.md autoriza push direto na `main` com checagem manual. Deploy: Vercel (inferido por `vercel.json`, `@vercel/oidc` e comentários), sem crons declarados.

---

## 11. Documentação (afirmações x realidade, amostra)

| Afirmação | Realidade |
|---|---|
| `next.config.ts`: "CSP aplicada no middleware (src/middleware.ts)" | arquivo é `src/proxy.ts` (ARCHITECTURE §150 já registra o rename) |
| `docs/API_CONTRACTS.md`: `/api/ai/repertoire`, `/api/ai/vocal-key`, `/api/ai/rehearsal-plan`, `/api/ai/transitions`, `/api/webhooks/supabase-auth`, `/api/cron/publish-scheduled`, `/api/cron/retention`, `/api/export/me` | nenhuma dessas rotas existe; existem `/api/me/export`, `/api/cron/deliver`, `/api/cron/repertoire` |
| `capabilities.ts`: "teste de paridade tests/unit/permissions-parity.test.ts" | arquivo não existe; a paridade está em `tests/unit/permissions.test.ts` |
| GATE_PROGRESS: "Gate 4 IMPLEMENTADO: … agenda/escalas" | agenda só tem criação de evento/sessão (sem editar/cancelar) |
