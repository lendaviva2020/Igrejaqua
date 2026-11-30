# 07 — Auditoria de Arquitetura e Lógica de Negócio (IGREJAQUA)

> Agente 06 — auditoria forense **somente leitura**. Data: 2026-11-30. Commit: `339969f`.
> Base: código real em `src/`, `supabase/migrations/` (31 arquivos, concatenados para busca), `tests/`, `vercel.json`, `package.json`.
> Documentos (`ARCHITECTURE`, `DOMAIN_RULES`, `GATES`, `API_CONTRACTS`) foram usados só como afirmação a conferir.
> Mapa estrutural completo: `01_SYSTEM_ARCHITECTURE.md`.
> Status: **COMPROVADO** = verificado no código/SQL citado; **HIPÓTESE** = inferência plausível não executada.

## Resumo por severidade

| Severidade | Qtde | IDs |
|---|---|---|
| CRITICAL | 0 | — |
| HIGH | 2 | ARCH-001, ARCH-002 |
| MEDIUM | 9 | ARCH-003 … ARCH-011 |
| LOW | 12 | ARCH-012 … ARCH-023 |
| INFO | 4 | ARCH-024 … ARCH-027 |

---

## 1. Aderência às regras declaradas (CLAUDE.md)

| Regra | Resultado | Evidência |
|---|---|---|
| Todo dado de igreja tem `church_id` | **Cumprida** | Das 52 tabelas, só `profiles`, `churches`, `push_subscriptions`, `rate_limit_buckets`, `idempotency_keys` não têm `church_id`; todas são globais ou por usuário. |
| FKs compostas `(church_id,id)` | **Cumprida nas tabelas-filhas** | `event_lineup`, `event_setlist`, `song_versions`, `family_members`, `finance_entries`, `song_collection_items` etc. usam FKs compostas. As tabelas-raiz referenciam `churches(id)`, como se espera. |
| RLS habilitada (não FORCE) | **Cumprida** | `20261126000600`: laço `enable row level security` em todas as tabelas `public`; as migrations seguintes habilitam explicitamente nas tabelas novas. |
| `church_id` nunca vem do cliente | **Cumprida** | Nenhum `schemas.ts` de entrada tem `churchId`. As actions usam `ctx.churchId` de `resolveChurchContext()`. `switchChurchAction` aceita um id, mas o revalida contra `listMyChurches` (vínculo ativo). As RPCs com `p_church` recebem o id do contexto. |
| `getUser()`, nunca `getSession()` | **Cumprida** | `grep getSession src` só encontra comentários. Proxy, `requireUser` e as rotas de API usam `auth.getUser()`. `assurance.ts` usa `getClaims()` (verifica a assinatura) apenas para o AAL. |
| IA consultiva | **Cumprida** | Escala: `/api/ai/schedule` só registra o run; aceitar cria **rascunho** (`event_lineup` draft) e publicar exige `publish_schedule`. Repertório: o cron gera rascunho e o setlist só nasce com `acceptRepertoireDraftAction`. Assistentes (`ai-assist`) devolvem texto para revisão; a cifra com IA só é gravada por `updateVersionChordsAction`, acionada pela pessoa. |
| Segredos só no servidor | **Cumprida (amostra)** | `lib/supabase/admin.ts` importa `server-only`. O service role aparece em 5 arquivos listados no 01 §5. |
| Sem `any`/TODO/placeholder | Fora do escopo deste agente (o lint é do agente de qualidade) | — |

Arquitetura geral: monólito modular com **lógica de negócio crítica no banco** (guards, RPCs, triggers). As Server Actions fazem validação zod, `can()` como pré-checagem de UX e chamadas com o JWT do usuário, e a RLS dá a decisão final. É um desenho consistente com o ADR-0004 e o ADR-0005.

---

## 2. Dependências circulares e acoplamento

- **Ciclos:** um detector próprio (DFS sobre imports `@/…` e relativos de 291 arquivos) encontrou **0 ciclos**.
- **Arestas módulo→módulo:** só `ai-assist → {engagement, events, repertoire}` e `engagement → content`. Os outros 19 módulos são independentes entre si.
- **Inversão de camada:** `lib/ai/prompts/assist.ts:2` faz `import type { ContentTone } from "@/modules/ai-assist/tones"`, ou seja, `lib` depende de um módulo de domínio (ver ARCH-020).
- **Integração pela UI:** a costura entre domínios fica nas páginas. `/agenda/[eventId]/page.tsx` agrega 8 módulos. É aceitável num monólito modular, mas os fluxos interdomínio (evento→escala→setlist→palco) não têm um serviço de aplicação próprio.
- **Separação de responsabilidades:** nenhum componente `"use client"` acessa o Supabase. Só 6 arquivos fora de `modules/` criam cliente Supabase (rotas de auth/MFA/API), todos no servidor. Exceção semântica: queries de `content` **escrevem** (ARCH-019).

---

## 3. Single Source of Truth

| Tema | Situação |
|---|---|
| Permissões de ministério TS × SQL | `MINISTRY_PERMISSIONS` (capabilities.ts) × enum `public.ministry_permission`. Há teste de paridade em `tests/unit/permissions.test.ts:46-48`, que lê as migrations. **Consistente**, mas o comentário aponta para um arquivo de teste inexistente (ARCH-022). |
| Regras de autorização | Três lugares: `capabilities.ts` (ações), `visibility.ts` (o que exibir) e RLS (`has_ministry_permission`, `has_any_ministry_permission`, `is_church_staff`). Os helpers SQL também tratam admin como superusuário, como `can()`. A divergência está no papel `leader` (ARCH-008). |
| Rodízio de escala | `church_settings.rotation_policy` é lido pelo guard SQL (só `allow_multi_function`) e pelo validador da IA (`max_per_month`, `max_gap`). Há dois aplicadores parciais (ARCH-004). |
| Enums de música | TS `SONG_SOURCE_TYPES` não tem `library`; `SONG_ORIGINS` não tem `public_domain` (intencional: o cliente não escolhe essas opções). `'own'` vira `permission_status='user_provided'` em `create_song` (ARCH-026). |
| Criação de música | **Ponto único:** os três caminhos (formulário, Finder → formulário, Biblioteca) usam a RPC `create_song`. Positivo. |
| Detecção de duplicidade | Duas normalizações diferentes (`foldText` na Biblioteca × `normalizeSongText` no Finder) e nenhuma barreira no banco (ARCH-015). |
| Rótulos | `PURPOSE_LABEL` (TS) e o `case` de finalidade nas funções SQL (`record_contribution_entry`, `notify_admins_contribution_approved`) duplicam "Dízimo/Oferta/Missões". Risco baixo de divergência (ARCH-027). |

---

## 4. Integração Louvor × Escalas × Ensaios × Repertório × Biblioteca × Cifras × Usuários × Igrejas × Administração

Caminho de dados real (comprovado):

```
churches ─┬─ church_memberships (role admin|leader|member, status) ── profiles/auth.users
          ├─ ministries ── ministry_memberships (functions[]) ── ministry_permissions
          │                         │
          │                         └──> event_lineup (escala por sessão+ministério+função) ──> notifications
          ├─ events (kind service|rehearsal|…) ── event_sessions (ministry_id opcional)
          │                                          ├── event_lineup
          │                                          └── event_setlist ──> song_versions (is_default, published)
          └─ songs ── song_versions (1 "Padrão") ── song_sources / song_imports / favorites / collections
                         ▲                 └──> /palco/[versionId]?tom=…
                         └── create_song ← formulário | Finder (revisão) | Biblioteca aberta (JSON 2 MB no servidor)
```

Pontos de desconexão:

1. **"Louvor" não existe como entidade.** O repertório é da igreja inteira e `manage_repertoire` em *qualquer* ministério dá controle total sobre ele (ARCH-007).
2. **Ensaio é só um `kind` de evento.** Não há vínculo ensaio→culto nem setlist herdado; a permissão `manage_rehearsals` só serve para criar eventos (ARCH-006).
3. **Setlist e escala não se conhecem.** `event_setlist.lead_membership_id` (ministrante) existe no schema mas não tem UI, e a escala do louvor não alimenta o setlist (ARCH-013).
4. **Palco abre uma música isolada.** Não navega pelo setlist do culto (ARCH-013).
5. **Administração:** não há tela de auditoria (`audit_logs` é gravado e nunca exibido) nem edição da política de rodízio (ARCH-004, ARCH-018).

---

## 5. Achados

### ARCH-001 — Ciclo de vida de evento incompleto (sem editar, cancelar, concluir ou excluir)
- **Categoria:** Fluxo incompleto · **Severidade:** HIGH · **Status:** COMPROVADO
- **Arquivo:linha:** `src/modules/events/actions.ts:11-47`; `supabase/migrations/20261126000800_event_fns.sql:12`; RLS `events_update`/`events_delete` em `20261126000600_rls_policies_grants.sql`
- **Descrição:** o módulo `events` só exporta `createEventAction` e `addSessionAction`. `create_event` grava `status='scheduled'`. Nenhum código da aplicação muda `events.status` para `cancelled`/`done`, altera horário, remove sessão ou exclui evento, embora as políticas RLS de update/delete existam.
- **Evidência:** `grep -n "export async function" src/modules/events/actions.ts` devolve 2 funções. `grep -rn "'done'\|\"done\"" src` só encontra DSR e `lib/ai/collectors/schedule.ts:88` (que **lê** `cancelled/done`, estados que nunca são atingidos).
- **Impacto:** culto remarcado ou cancelado não pode ser corrigido. Escalas publicadas continuam valendo, a checagem de sobreposição (R-07/R-08) usa horários errados, a IA trata eventos passados como ativos e evento cadastrado errado fica para sempre na agenda.
- **Recomendação:** criar `updateEventAction`, `cancelEventAction` (que cascateie o cancelamento da escala e notifique), `removeSessionAction` e a marcação de concluído (job ou ação), cobertos por testes SQL das transições.
- **Dependências:** ARCH-003 (notificação de cancelamento), ARCH-002.

### ARCH-002 — Ausência de pipeline de CI: push direto na `main` sem gate automatizado
- **Categoria:** Arquitetura/processo · **Severidade:** HIGH · **Status:** COMPROVADO
- **Arquivo:linha:** raiz do repositório (sem `.github/`); `vercel.json:1-4`; `package.json` (`check`)
- **Descrição:** não há workflow de CI versionado. `npm run check` cobre só typecheck, lint e unit; build, testes SQL/RLS e E2E dependem de execução manual. O CLAUDE.md autoriza commit e push direto na `main`.
- **Evidência:** `ls .github` → inexistente. `vercel.json` = `{ "regions": ["pdx1"] }`.
- **Impacto:** regressões de RLS ou de regras de negócio no banco (onde está a maior parte da lógica) podem chegar a produção sem que a suíte SQL rode.
- **Recomendação:** workflow de PR/push com `check`, `build` e `test:sql` (Postgres de serviço), com proteção de branch, ou pelo menos um check obrigatório na Vercel.
- **Dependências:** —

### ARCH-003 — Cancelamento ou recusa de escala não notifica ninguém (o comentário afirma o contrário)
- **Categoria:** Fluxo incompleto / inconsistência · **Severidade:** MEDIUM · **Status:** COMPROVADO
- **Arquivo:linha:** `src/modules/schedules/actions.ts:46`; `supabase/migrations/20261126001000_notification_triggers.sql:21`
- **Descrição:** `removeLineupAction` comenta "o correto é cancelar (mantém histórico e **notifica**)", mas a única trigger de escala (`notify_lineup_published`) retorna cedo quando `new.status <> 'published'`. Cancelamento não avisa o escalado e recusa (`declined`) não avisa o líder. Também não há aviso quando o setlist muda.
- **Evidência:** `if new.status <> 'published' or (tg_op = 'UPDATE' and old.status = 'published') then return new; end if;`. A lista de `perform private.notify(` no SQL tem só 7 chamadas: escala publicada, conteúdo, Pix aprovado, pedido de entrada, repertório IA, chave Pix e conta MP.
- **Impacto:** a pessoa vai ao culto sem estar escalada, e o líder não descobre recusas sem abrir a agenda.
- **Recomendação:** criar trigger para `published|confirmed → cancelled` (avisar o escalado) e `→ declined` (avisar quem tem `manage_schedule` no ministério). Corrigir o comentário.
- **Dependências:** ARCH-001.

### ARCH-004 — Política de rodízio aplicada só pela IA; escala manual a ignora e não há tela para configurá-la
- **Categoria:** Regra de negócio / SSOT · **Severidade:** MEDIUM · **Status:** COMPROVADO
- **Arquivo:linha:** `supabase/migrations/20261126000200_identity_tenancy.sql:55-56` (default); `20261126000400_events_music_schedule.sql:241` (guard lê só `allow_multi_function`); `src/lib/ai/validators/schedule.ts:141` (`MONTHLY_LIMIT`)
- **Descrição:** `rotation_policy` define `window_weeks`, `max_gap`, `max_per_month`, `allow_back_to_back` e `allow_multi_function`. O guard do banco aplica só `allow_multi_function`. `max_per_month`/`max_gap` só valem no validador da IA. `allow_back_to_back` nunca é lido. `src/modules/settings` não escreve `rotation_policy`, então o valor padrão é fixo para todas as igrejas.
- **Evidência:** `grep -rn "max_per_month\|allow_back_to_back" src` só retorna `lib/ai/*`.
- **Impacto:** a mesma pessoa pode ser escalada manualmente acima do limite mensal ou em cultos seguidos. A regra muda conforme o caminho (IA × manual).
- **Recomendação:** levar R-13/R-14 para o guard SQL (no mínimo como aviso com override auditado, como R-10), expor a configuração em `/configuracoes` e remover chaves sem uso.
- **Dependências:** —

### ARCH-005 — Cobranças Pix pendentes nunca expiram
- **Categoria:** Fluxo incompleto (financeiro) · **Severidade:** MEDIUM · **Status:** COMPROVADO
- **Arquivo:linha:** `supabase/migrations/20261126001100_pix_charges.sql:18`; `src/modules/contributions/actions.ts:41-57` (chave Pix) e `:68-77` (MP, 30 min); `src/modules/contributions/provider-writes.ts:30-39`
- **Descrição:** cobranças pela **chave Pix da igreja** não recebem `expires_at` e ficam `pending` até a administração revisar. As do **Mercado Pago** só mudam para `expired` se chegar webhook ou alguém clicar em "atualizar". Nenhum job (pg_cron, `/api/cron/*`, `run_retention`) expira pendências, e nenhuma notificação avisa a tesouraria de que há Pix por chave aguardando conferência (o aviso só existe para `approved`).
- **Evidência:** `grep "'expired'"` no SQL só aparece no enum. `notify_admins_contribution_approved` retorna se `new.status <> 'approved'`.
- **Impacto:** pendências acumulam, a conferência manual fica esquecida e a fila de "a conferir" na tesouraria cresce indefinidamente.
- **Recomendação:** criar um job de expiração (MP: `expires_at < now()` → reconsulta; chave: TTL configurável), notificar admins sobre Pix por chave pendente e mostrar a idade da pendência.
- **Dependências:** ARCH-009 (agendadores).

### ARCH-006 — "Ensaios" não existem como funcionalidade; a permissão `manage_rehearsals` é decorativa
- **Categoria:** Integração Louvor/Ensaios · **Severidade:** MEDIUM · **Status:** COMPROVADO
- **Arquivo:linha:** `src/modules/events/schemas.ts:5-6`; `src/lib/permissions/capabilities.ts:44`; enum `ai_run_kind` em `20261126000100_extensions_enums_helpers.sql`
- **Descrição:** ensaio é apenas `events.kind='rehearsal'`. Não há vínculo com o culto que o ensaio prepara, nem herança de setlist ou escala, nem pauta. `manage_rehearsals` só entra em `event.manage`, que permite criar *qualquer* evento. Os valores `rehearsal_plan`, `transitions` e `vocal_key` de `ai_run_kind`, e as rotas `/api/ai/rehearsal-plan|transitions|vocal-key` documentadas em `API_CONTRACTS.md:46-48`, não existem no código.
- **Evidência:** `grep -rni "ensaio\|rehears" src` retorna só rótulos, a landing e o enum. `grep -rn "rehearsal_plan\|vocal_key\|transitions" src` não retorna nada.
- **Impacto:** a landing promete "a equipe chega ao ensaio sabendo o que tocar" (`(marketing)/page.tsx:22,129`), mas o ensaio não aponta para o repertório do culto.
- **Recomendação:** vincular o evento de ensaio a sessões-alvo (FK `prepares_session_id`), exibir o setlist-alvo no ensaio, restringir `manage_rehearsals` a eventos `kind='rehearsal'` e limpar o enum e a documentação.
- **Dependências:** ARCH-007, ARCH-013.

### ARCH-007 — Repertório e agenda não são escopados por ministério (qualquer ministério controla tudo)
- **Categoria:** Multi-tenancy interno / RBAC · **Severidade:** MEDIUM · **Status:** COMPROVADO (desenho) · intenção do responsável: HIPÓTESE
- **Arquivo:linha:** `src/lib/permissions/capabilities.ts:44,49,50`; RLS `songs_write_*` (`20261126000600_rls_policies_grants.sql:114-116`), `events_*`, `setlist_*`
- **Descrição:** `repertoire.manage`, `setlist.manage` e `event.manage` são `anyMinistry`, e a RLS usa `has_any_ministry_permission`. Quem tem `manage_repertoire` no ministério infantil edita, troca a cifra e soft-deleta músicas do louvor. Quem tem `manage_schedule` em qualquer ministério cria eventos da igreja inteira e mexe em qualquer setlist.
- **Evidência:** `"repertoire.manage": { kind: "anyMinistry", anyOf: ["manage_repertoire"] }`.
- **Impacto:** a separação entre ministérios vale para a escala, mas não vale para repertório, setlists e agenda.
- **Recomendação:** associar `songs` e `event_setlist` a um ministério dono (ou a sessões com `ministry_id`) e usar `has_ministry_permission` com escopo, ou documentar explicitamente que o modelo é "igreja inteira".
- **Dependências:** ARCH-006.

### ARCH-008 — Papel `leader` da igreja só concede visibilidade, nenhuma capacidade (SSOT dividida)
- **Categoria:** SSOT / RBAC · **Severidade:** MEDIUM · **Status:** COMPROVADO
- **Arquivo:linha:** `src/lib/permissions/visibility.ts:9-11`; `src/lib/permissions/capabilities.ts:36-67`; SQL `private.is_church_staff` (`20261129000300_member_visibility.sql`)
- **Descrição:** `CAPABILITIES` não tem regra para `leader`. Fora a visibilidade (ver todos os ministérios e células), um `leader` sem permissão de ministério tem as mesmas ações de um `member`. O cadastro oferece o caminho "liderança" (`SIGNUP_INTENTS`) e `/membros` permite promover a `leader`, sem explicar o que o papel faz. As regras de autorização ficam espalhadas por três fontes (capabilities, visibility, RLS).
- **Evidência:** `grep "leader"` em `capabilities.ts` só encontra `CHURCH_ROLES`.
- **Impacto:** quem é promovido a liderança espera poder agir e não consegue. Gera confusão operacional e pedidos de "virar admin", o que amplia privilégio.
- **Recomendação:** definir no RBAC.md o que `leader` pode fazer e refletir em `CAPABILITIES` e na RLS, ou fundir `visibility.ts` em capacidades do tipo `view.*`.
- **Dependências:** —

### ARCH-009 — Agendamentos críticos dependem de configuração externa não versionada
- **Categoria:** Arquitetura operacional · **Severidade:** MEDIUM · **Status:** COMPROVADO
- **Arquivo:linha:** `vercel.json:1-4`; `src/app/api/cron/deliver/route.ts:18`; `src/app/api/cron/repertoire/route.ts:20`; `supabase/migrations/20261126001300_scheduled_publishing.sql:35-39`; `20261126001600_retention_and_delivery.sql:136-140`
- **Descrição:** a entrega de e-mail/push e o job de repertório por IA exigem um agendador externo com `CRON_SECRET`. A publicação agendada e a retenção LGPD dependem de `pg_cron`, que é opcional: se faltar, a migration só emite `notice`. A publicação agendada passa então a ocorrer só quando alguém abre `/comunicados`, e a retenção não roda.
- **Evidência:** `raise notice 'pg_cron indisponível: a retenção precisa ser executada por outro agendador'`.
- **Impacto:** notificações por e-mail/push e retenção LGPD podem estar silenciosamente desligadas em produção.
- **Recomendação:** declarar `crons` no `vercel.json` (ou Vercel Schedules) e adicionar um health-check que alerte quando `cron.job` estiver vazio ou a fila crescer.
- **Dependências:** ARCH-005.

### ARCH-010 — Visitantes: consentimento de contato inferido, sem conversão para membro
- **Categoria:** Regra de negócio / LGPD · **Severidade:** MEDIUM · **Status:** COMPROVADO
- **Arquivo:linha:** `src/modules/visitors/actions.ts:17-22`; `src/modules/visitors/schemas.ts:3`
- **Descrição:** `contact_consent_at` recebe `now()` sempre que telefone ou e-mail são informados. O consentimento é presumido pelo preenchimento feito por um terceiro (o líder) e não declarado pelo titular. O status `integrado` não liga o visitante a `church_memberships`.
- **Evidência:** `contact_consent_at: hasContact ? new Date().toISOString() : null`. Não há campo de consentimento no schema de entrada.
- **Impacto:** base legal frágil para guardar contato de não membros. Histórico de visitante e membro ficam desconectados.
- **Recomendação:** exigir uma confirmação explícita ("a pessoa autorizou o contato") e registrar quem a declarou. Adicionar `converted_membership_id` ao integrar.
- **Dependências:** auditoria de privacidade.

### ARCH-011 — Reescalar a mesma pessoa e função após cancelamento quebra por restrição única
- **Categoria:** Regra de negócio (escala) · **Severidade:** MEDIUM · **Status:** COMPROVADO (schema) · mensagem exibida ao usuário: HIPÓTESE
- **Arquivo:linha:** `supabase/migrations/20261126000400_events_music_schedule.sql:132`; `src/modules/schedules/actions.ts:47-52`
- **Descrição:** escala publicada não é apagada, vira `cancelled`. A restrição `unique (church_id, session_id, ministry_membership_id, function)` inclui linhas canceladas, então inserir de novo a mesma pessoa na mesma função da sessão falha com 23505. O guard de sobreposição ignora canceladas, mas a unicidade não.
- **Evidência:** a constraint não tem filtro de status. `removeLineupAction` faz `update({ status: "cancelled" })` quando `status <> 'draft'`.
- **Impacto:** o líder cancela por engano e não consegue desfazer. As transições permitidas (`cancelled` é terminal) também não deixam reativar.
- **Recomendação:** trocar por índice único parcial `where status <> 'cancelled'`, ou permitir `cancelled → draft`.
- **Dependências:** ARCH-003.

### ARCH-012 — Tabela legada `contributions` sem nenhum uso (duplica `church_pix_keys`/`pix_charges`)
- **Categoria:** Duplicação / tabela sem tela · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `supabase/migrations/20261126000500_community_audit_privacy.sql:114-131` (+ RLS `contrib_*`, trigger de auditoria)
- **Descrição:** a tabela guarda uma chave Pix estática por "campanha" (`pix_key`, `beneficiary_name`, `brcode_payload`). O fluxo real usa `church_pix_keys` e `pix_charges`. Não há referência a `from("contributions")` em `src/`.
- **Evidência:** `grep -rn '"contributions"' src` → vazio.
- **Impacto:** é uma segunda fonte de chave Pix gravável por admin pela API (RLS `contrib_i`). Confunde auditorias, exportações e LGPD.
- **Recomendação:** remover por migration nova (após confirmar que não há dados) ou documentar como reservada e revogar os grants.
- **Dependências:** —

### ARCH-013 — Setlist desconectado da escala e Palco sem navegação de culto
- **Categoria:** Integração Louvor/Repertório/Palco · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `src/app/(stage)/palco/[versionId]/page.tsx:19-53`; `src/app/(app)/agenda/[eventId]/setlist-panel.tsx:33`; schema `event_setlist` (`lead_membership_id`, `capo_override`, `transition_note`)
- **Descrição:** o Palco é por `versionId`: não sabe a sessão, não tem "próxima/anterior" e o "Sair" volta ao repertório, não ao culto. `lead_membership_id`, `capo_override` e `transition_note` não são lidos nem escritos em `src/` (`grep` vazio). O setlist não tem estado de publicação nem aviso aos escalados.
- **Impacto:** no culto, o músico volta à agenda entre uma música e outra. O tom por ministrante não é modelado.
- **Recomendação:** criar a rota `/palco/sessao/[sessionId]` com navegação pelo setlist, expor ministrante, capo e transição, e notificar alterações do setlist aos escalados do louvor.
- **Dependências:** ARCH-006, ARCH-007.

### ARCH-014 — Repertório sem edição de metadados, exclusão ou múltiplas versões
- **Categoria:** Fluxo incompleto · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `src/modules/repertoire/actions.ts:12-67`
- **Descrição:** só é possível criar uma música e trocar a cifra da versão. O schema permite várias versões (`label`, `is_default`, `status`) e soft-delete (`deleted_at`), sem UI. Título, artista, tom, BPM e tags não são editáveis. `ccli_number`, `melody_low/high` e `church_settings.stage_defaults/retention_policy` não têm uso em `src/`.
- **Impacto:** erro de digitação no título ou no tom exige recriar a música. Duplicatas não podem ser removidas.
- **Recomendação:** adicionar ações de editar, arquivar e criar versão (com a mesma checagem `manage_repertoire`) e remover colunas mortas.
- **Dependências:** ARCH-015.

### ARCH-015 — Duplicidade de músicas sem barreira no banco e com duas normalizações
- **Categoria:** Duplicação / SSOT · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `src/app/(app)/repertorio/biblioteca/page.tsx:31,72`; `src/modules/repertoire/finder-actions.ts:72-78`; `src/modules/repertoire/library-actions.ts:19-58`
- **Descrição:** a Biblioteca marca "Já está no repertório" comparando `foldText(title)`. O Finder usa `normalizeSongText` + `findMatches`. `addLibrarySongAction` e `createSongAction` não verificam duplicidade no servidor e não há índice único em `songs`.
- **Impacto:** duplo clique ou corrida entre abas cria músicas duplicadas, e a mesma música pode aparecer em um caminho como "nova" e em outro como "existente".
- **Recomendação:** unificar a normalização e checar no servidor (aviso + confirmação), ou usar um índice único parcial por título normalizado.
- **Dependências:** ARCH-014.

### ARCH-016 — Remoção de item do setlist não é atômica (o comentário diz que é)
- **Categoria:** Consistência · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `src/modules/setlists/actions.ts:29-38`
- **Descrição:** faz `delete` e depois `select` + `rpc reorder_setlist` em chamadas separadas. Se a segunda parte falhar, o item já foi removido e as posições ficam com buraco (o comentário diz "de forma atômica").
- **Impacto:** baixo: a ordem relativa se mantém e a UI exibe por `position`.
- **Recomendação:** criar a RPC `remove_from_setlist` que apaga e compacta na mesma transação.
- **Dependências:** —

### ARCH-017 — Escala: status `replaced` sem fluxo, resposta sem janela temporal e notificação deduplicada para sempre
- **Categoria:** Regra de negócio · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `20261126000400_events_music_schedule.sql:216-226` (transições); `20261126001000_notification_triggers.sql` (dedupe `'lineup:'||id`)
- **Descrição:** (a) `declined → replaced` existe no enum e no guard, mas nenhuma ação o produz; a substituição é feita cancelando e criando outra linha. (b) O guard não impede confirmar ou recusar depois do início da sessão. (c) Em `published → draft → published`, a `dedupe_key` igual faz o `insert … on conflict do nothing` descartar o novo aviso.
- **Impacto:** histórico de substituição ambíguo, respostas sem sentido após o culto e republicação silenciosa.
- **Recomendação:** criar uma ação "substituir" que marque `replaced` e crie a nova linha, bloquear respostas após `starts_at` e incluir versão ou `updated_at` na `dedupe_key`.
- **Dependências:** ARCH-003.

### ARCH-018 — Auditoria gravada mas sem tela; capacidades declaradas e nunca usadas
- **Categoria:** Funcionalidade isolada · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `src/lib/permissions/capabilities.ts:55-56,84-96`; triggers `trg_audit_*` (migration 0005)
- **Descrição:** `audit_logs` recebe triggers de várias tabelas, mas não há consulta nem tela. `audit.view`, `data.export`, `assertCan` e `ForbiddenError` não são usados fora do próprio arquivo.
- **Impacto:** a administração não consegue investigar quem alterou escala, papel ou finanças, embora o dado exista.
- **Recomendação:** criar `/configuracoes/auditoria` (admin, MFA) ou remover as capacidades mortas.
- **Dependências:** —

### ARCH-019 — Queries de comunicados executam escrita (publicação agendada na leitura)
- **Categoria:** Separação de responsabilidades · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `src/modules/content/queries.ts:18,57`
- **Descrição:** `listContent`/consultas chamam `rpc("publish_due_content")` antes de ler. A leitura passa a publicar conteúdo e a disparar notificações por trigger, executada por qualquer membro ativo.
- **Impacto:** efeito colateral escondido numa leitura, com latência extra e notificação disparada por uma visita a página. É a compensação pela ausência de pg_cron (ARCH-009).
- **Recomendação:** manter a publicação só no agendador e, se quiser o fallback, chamá-lo explicitamente na página, documentado.
- **Dependências:** ARCH-009.

### ARCH-020 — Inversão de camadas: `lib/ai` importa tipo de `modules/ai-assist`
- **Categoria:** Acoplamento · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `src/lib/ai/prompts/assist.ts:2`
- **Descrição:** `import type { ContentTone } from "@/modules/ai-assist/tones"`, enquanto `modules/ai-assist/actions.ts` importa `lib/ai/*`. Não forma ciclo em runtime (o import é só de tipo e o detector achou 0 ciclos), mas inverte a direção lib → módulo.
- **Recomendação:** mover `tones.ts` para `lib/ai/` (ou `lib/ai/schemas`).
- **Dependências:** —

### ARCH-021 — Join request e convite: fim de fluxo sem aviso
- **Categoria:** Fluxo incompleto · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `src/modules/members/actions.ts:26` (comentário "Envio por e-mail ainda não existe"), `:83-94`
- **Descrição:** o convite individual não envia e-mail (o admin copia o link). A aprovação ou recusa do pedido de entrada não notifica o solicitante (sem trigger; a pessoa ainda não tem membership ativa para receber notificação in-app).
- **Impacto:** o solicitante não sabe que foi aprovado até tentar entrar de novo.
- **Recomendação:** enviar e-mail transacional (o Resend já está integrado) no convite e na decisão.
- **Dependências:** ARCH-009.

### ARCH-022 — Documentação divergente do código
- **Categoria:** Documentação · **Severidade:** LOW · **Status:** COMPROVADO
- **Arquivo:linha:** `src/lib/permissions/capabilities.ts:2-3`; `next.config.ts:5`; `docs/API_CONTRACTS.md:44-53`; `docs/GATES/GATE_PROGRESS.md` (Gate 4 "agenda/escalas IMPLEMENTADO")
- **Descrição:** o comentário cita `tests/unit/permissions-parity.test.ts` (inexistente) e `src/middleware.ts` (é `src/proxy.ts`). `API_CONTRACTS` lista 8 rotas inexistentes, com contratos diferentes do real (ex.: `/api/ai/schedule` recebe `slots`, não `functions[]`). O GATE declara a agenda implementada, embora sem edição nem cancelamento (ARCH-001).
- **Recomendação:** regenerar o API_CONTRACTS a partir das rotas reais e corrigir os comentários.
- **Dependências:** ARCH-001.

### ARCH-023 — Webhook do MP pode chegar antes do vínculo do pagamento e é descartado sem retry
- **Categoria:** Concorrência (pagamentos) · **Severidade:** LOW · **Status:** HIPÓTESE
- **Arquivo:linha:** `src/modules/contributions/sync.ts:14-15`; `src/app/api/webhooks/mercadopago/route.ts:36-38`; `src/modules/contributions/actions.ts:68-77`
- **Descrição:** `createPixPayment` acontece antes de `attachProviderPayment`. Se a notificação chegar entre os dois, `findChargeByProviderPaymentId` devolve `null`, o resultado é `unknown_payment` e a resposta HTTP é 200, então o provedor não reenvia. Esse webhook seria só o de criação (`pending`). A aprovação costuma vir depois, e `refreshChargeAction` serve de rede de segurança.
- **Impacto:** baixo. Atraso de status em casos raros.
- **Recomendação:** responder 404/5xx em `unknown_payment` recente para forçar retry, ou procurar por `external_reference`.
- **Dependências:** ARCH-005.

### ARCH-024 — Sem tipos gerados do Supabase; resultados tratados com casts
- **Categoria:** Qualidade arquitetural · **Severidade:** INFO · **Status:** COMPROVADO
- **Arquivo:linha:** `src/lib/supabase/server.ts` (cliente sem `Database`); 29 ocorrências de `as unknown[]` / `as { … }` em `src/modules`
- **Descrição:** a validação é compensada em parte por `z.parse`, mas inserts e updates não têm checagem de coluna em tempo de compilação. Renomear uma coluna numa migration só aparece em runtime.
- **Recomendação:** gerar `Database` (`supabase gen types`) e tipar `createServerClient<Database>`.

### ARCH-025 — Financeiro: lançamento manual pode duplicar contribuição já automática
- **Categoria:** Regra de negócio · **Severidade:** INFO · **Status:** HIPÓTESE
- **Arquivo:linha:** `src/modules/finance/actions.ts:23-42`; `supabase/migrations/20261129000100_contribution_finance_entries.sql`
- **Descrição:** desde 2026-11-29, as contribuições aprovadas viram entrada automaticamente. `createEntryAction` não avisa se já existe entrada com a mesma referência ou valor e data. Tesourarias acostumadas a lançar à mão podem duplicar.
- **Recomendação:** avisar sobre possível duplicata (mesma data, valor e categoria de contribuição).

### ARCH-026 — Enums de origem/fonte de música divergem entre TS e SQL (intencional, mas não documentado)
- **Categoria:** SSOT · **Severidade:** INFO · **Status:** COMPROVADO
- **Arquivo:linha:** `src/modules/repertoire/schemas.ts:7,15`; `supabase/migrations/20261130000200_song_finder.sql` (`song_content_origin`, `song_source_type`); `create_song` (`'own'` → `permission_status='user_provided'`)
- **Descrição:** o TS omite `public_domain` e `library` (reservados ao servidor). `'own'` (composição própria) é registrado como `user_provided` em `song_sources.permission_status`.
- **Recomendação:** criar um teste de paridade com lista de exceções explícita e mapear `own` para um status próprio.

### ARCH-027 — Rótulos de finalidade de contribuição duplicados TS × SQL
- **Categoria:** SSOT · **Severidade:** INFO · **Status:** COMPROVADO
- **Arquivo:linha:** `src/modules/contributions/schemas.ts:5`; `20261129000100_contribution_finance_entries.sql` (`contribution_category`, `record_contribution_entry`); `20261126002000_notify_admin_contribution.sql`
- **Descrição:** "Dízimo/Oferta/Missões/Outro" aparece em 4 lugares.
- **Recomendação:** manter, mas cobrir com um teste que compare as chaves de `PURPOSES` com os `case` SQL.

---

## 6. Regras de negócio por domínio (resumo da verificação)

| Domínio | Implementado e comprovado | Lacunas |
|---|---|---|
| Escala | Guard SQL: transições R-11, `publish_schedule`, pessoa ativa (R-09), indisponibilidade com override auditado (R-10), sobreposição entre sessões (R-07/08), membro comum só confirma/recusa (RLS `lineup_update_own` + guard), notificação ao publicar | ARCH-003, 004, 011, 017 |
| Disponibilidade | `unavailabilities` + `is_unavailable_on` usados pelo guard e pela IA | sem pré-checagem visual na UI de inclusão manual (o erro vem do banco) |
| Setlist | posição única *deferrable*, reordenação validada (cardinalidade e permissão), só versões publicadas | ARCH-013, 016 |
| Repertório | criação transacional única (`create_song`), declaração de direitos obrigatória, Finder sem gravação, Biblioteca com crédito CC obrigatório (rollback lógico se falhar) | ARCH-014, 015 |
| Contribuições | dinheiro sempre na conta da igreja, status pela API do provedor, transições monotônicas (`canTransition`), atualização otimista, estorno só admin + MP, entrada automática no livro-caixa idempotente | ARCH-005, 012, 023 |
| Financeiro | categoria automática, estorno automático em reembolso, CSV | ARCH-025 |
| Oração | criação por RPC (anonimato via `prayer_request_authors`), rate limit, moderação auditada | sem notificação ao autor ou à equipe de intercessão |
| Comunicados | publicação agendada, audiência igreja/ministério, notificação, "eu vou" | ARCH-019 |
| Células | reunião + presença com compensação manual (apaga reunião se a presença falhar) | compensação não transacional (mesmo padrão de ARCH-016) |
| Visitantes | acompanhamentos, retenção de contato (`visitor_retention`) | ARCH-010 |
| Famílias | membro com conta OU dependente (CHECK) | sem vínculo com visitantes ou células |
| Igrejas/Usuários | vínculo revalidado a cada requisição, MFA obrigatório para admin, pedido `pending` com notificação aos admins | ARCH-008, 021 |

---

## 7. Duplicações e funcionalidades isoladas (lista consolidada)

- **Importadores de música:** não há dois importadores concorrentes. `import/*` (extração e fetch seguro) e `sources/*` (adaptadores) são camadas do mesmo Finder, e todos os caminhos gravam via `create_song`. A duplicação real está só na normalização de duplicidade (ARCH-015).
- **"Eu vou" duplicado conceitualmente:** `event_rsvps` (sessões) e `content_responses` (comunicados com confirmação) são dois mecanismos de presença prevista que não se cruzam (INFO, sem ID).
- **Tabelas e colunas sem tela/uso:** `contributions` (ARCH-012), `audit_logs` (ARCH-018), `idempotency_keys` (sem uso em `src/`, só retenção), `songs.ccli_number`, `song_versions.melody_low/high`, `church_settings.stage_defaults/retention_policy`, `event_setlist.lead_membership_id/capo_override/transition_note`.
- **Telas sem entrada no menu:** nenhuma órfã. Rotas secundárias são alcançadas por links (01 §4.3).
