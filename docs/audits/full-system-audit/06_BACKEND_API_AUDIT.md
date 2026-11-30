# 06 — Auditoria de Backend & API (AGENT 05)

Data: 2026-11-30 · Escopo: somente leitura · Repositório: `/home/user/Igrejaqua`

## 1. Resumo

Foram auditados **11 Route Handlers** (9 em `src/app/api/**`, mais `src/app/(auth)/callback/route.ts` e `src/app/(app)/financeiro/exportar/route.ts`) e **28 arquivos de Server Actions** (cerca de 90 actions exportadas), junto com as integrações que eles usam: Mercado Pago (OAuth, Pix, webhook, estorno), IA (DeepSeek/AI Gateway), API da Bíblia, importador de músicas (busca de páginas externas protegida contra SSRF), fila de e-mail/push e rate limit.

O backend está acima da média. Todas as actions validam a entrada com Zod `.strict()` antes de agir. O `church_id` sempre vem do contexto do servidor (`resolveChurchContext`), nunca do cliente. A identidade é verificada com `getUser()`, e `getSession()` não aparece em lugar nenhum. O service role fica em poucos módulos, sempre depois de autorização ou em fluxos sem usuário (cron e webhook). O rate limit é atômico no Postgres e falha fechado em produção. O webhook do Mercado Pago confere a assinatura HMAC em tempo constante e trata o corpo como não confiável. O OAuth do Mercado Pago usa `state` e PKCE e amarra o retorno à mesma pessoa e à mesma igreja.

Os problemas encontrados se concentram em **robustez de integrações externas** (timeouts que não cobrem a resposta inteira, ausência de idempotência no envio de e-mail, SSRF cego por meio do endpoint de push), **operações em vários passos sem transação** e **deletes e updates que retornam `ok` mesmo afetando 0 linhas**.

| Severidade | Quantidade |
|---|---|
| CRITICAL | 0 |
| HIGH | 0 |
| MEDIUM | 5 |
| LOW | 10 |
| INFO | 6 |

## 2. Metodologia

- Listei as rotas com `find src/app -name route.ts` e as actions com `grep -rl "use server" src`.
- Li integralmente cada handler e cada action, além das bibliotecas que eles chamam (`src/lib/payments/*`, `src/lib/ai/*`, `src/lib/bible/client.ts`, `src/modules/repertoire/import/safe-fetch.ts` e `address-guard.ts`, `src/lib/notifications/*`, `src/lib/security/rate-limit.ts`, `src/lib/auth/context.ts`, `src/lib/result.ts`).
- Conferi no SQL das migrations (`supabase/migrations/*.sql`) as funções RPC e as políticas citadas: `create_song`, `rate_limit_hit`, `save_push_subscription`, `claim_notification_deliveries`, `ai_begin_schedule_run`, `get_ministry_availability`, `reorder_setlist`, `moderate_prayer_request`, os grants de `pix_charges` e `church_mercadopago_accounts`, `ai_repertoire_*`.
- Fiz um experimento local, num script Node no scratchpad e fora do repositório, para confirmar a semântica do `timeout` de `http.request` (BE-002).
- Não chamei APIs externas, não acessei produção, não li `.env`, não rodei build nem a suíte de testes.

## 3. Inventário de endpoints

| # | Arquivo | Método | Validação | Autorização | Tabelas/RPCs | Idempotência | Observações |
|---|---|---|---|---|---|---|---|
| R1 | `src/app/api/ai/runs/[runId]/route.ts` | POST | `runId` uuid; corpo `{action}` Zod strict; exige `application/json` | `getUser()`; o RPC revalida a permissão | `ai_accept_schedule_run`, `ai_discard_run` (client do usuário) | O banco controla o status da execução | OK. Não há limite de tamanho do corpo, mas o schema é mínimo |
| R2 | `src/app/api/ai/schedule/route.ts` | POST | Zod strict (slots ≤ 12, count ≤ 10); JSON | `getUser()`; coleta com RLS; `ai_begin_schedule_run` checa `manage_schedule` | `event_sessions`, `church_settings`, `get_ministry_availability`, `church_directory`, `event_lineup`, `ai_begin_schedule_run`, `ai_finish_run` | Rate limit por usuário (10/h) e por igreja (60/dia) | Ver BE-010 (quota da igreja consumida antes da checagem de permissão) |
| R3 | `src/app/api/cron/deliver/route.ts` | GET/POST | — | `Bearer CRON_SECRET` comparado com `timingSafeEqual`; 503 se o segredo tiver menos de 16 caracteres | `claim_notification_deliveries`, `complete_notification_delivery`, `drop_push_subscription` (service role) | Lease de 5 min com `FOR UPDATE SKIP LOCKED` | BE-003, BE-004, BE-005; sem `maxDuration` |
| R4 | `src/app/api/cron/repertoire/route.ts` | GET/POST | — | Igual a R3 | `ai_repertoire_due_sessions/context/record` (service role) | Filtro "não existe execução nas últimas 20 h"; sem trava | BE-011 |
| R5 | `src/app/api/me/export/route.ts` | GET | — | `getUser()`; leitura com RLS (client do usuário) | `profiles`, `church_memberships`, `data_subject_requests`, `consent_records`, `notification_preferences`, `ministry_memberships`, `event_rsvps`, `unavailabilities`, `event_lineup` | Somente leitura | Erros das consultas são ignorados e viram `[]` (BE-016) |
| R6 | `src/app/api/payments/mercadopago/connect/route.ts` | GET | — | `resolveChurchContext()` (com MFA para admin) + `can(finance.manage)` | — (gera o cookie OAuth) | — | OK: `state` de 24 bytes, PKCE S256, cookie httpOnly/lax com path restrito e 10 min |
| R7 | `src/app/api/payments/mercadopago/callback/route.ts` | GET | regex no `code`; `state` em tempo constante; cookie Zod strict | Mesmo `userId` e `churchId` do cookie + `can(finance.manage)` | `church_mercadopago_accounts` (service role, upsert) | Upsert por `church_id` (PK) | OK. O cookie é apagado em todos os caminhos |
| R8 | `src/app/api/vitals/route.ts` | POST | 1 KB (`content-length` e corpo real), Zod | Pública; recusa `sec-fetch-site: cross-site` | Nenhuma (só log) | — | OK |
| R9 | `src/app/api/webhooks/mercadopago/route.ts` | POST | Zod não-strict (proposital); `data.id` | HMAC `x-signature` (`ts` + `v1`), `timingSafeEqual` | `pix_charges` (service role) + GET `/v1/payments/{id}` | Transição otimista `eq(status, from)`; estados finais não voltam | BE-008 (sem janela de tempo), BE-013 |
| R10 | `src/app/(auth)/callback/route.ts` | GET | `next` por `safeNextPath` | `exchangeCodeForSession` (PKCE do Supabase) | Supabase Auth | — | OK |
| R11 | `src/app/(app)/financeiro/exportar/route.ts` | GET | `MonthSchema` | `resolveChurchContext` + `can(finance.manage)` (404 se não puder) | `finance_entries` (RLS) | Somente leitura | OK: CSV neutraliza fórmulas (`=+-@\t\r`) |

`src/proxy.ts`: não abre sessão para `/api/webhooks/`, `/api/cron/` e `/api/vitals`, o que está correto. Os demais Route Handlers fazem a própria autenticação; o proxy apenas redireciona páginas protegidas.

## 4. Inventário de Server Actions

Legenda de autorização: **ctx** = `resolveChurchContext()` (vínculo ativo revalidado e MFA para admin); **can(x)** = checagem de capacidade na aplicação; **RLS/RPC** = a barreira final está no banco, sempre com `createSupabaseServerClient()` (client do usuário). Todas as actions validam a entrada com Zod `.strict()`, salvo quando indicado.

| Arquivo | Action | Autorização | Tabelas/RPC | Verifica linhas afetadas? | Observações |
|---|---|---|---|---|---|
| ai-assist/actions.ts | draftContentAction | ctx + admin ou `manage_content` + RPC `ai_begin_assist_run` | RPC | n/a | Rate limit 20/h por usuário; teto diário no banco |
| | explainPassageAction | ctx + RPC | getBible + RPC | n/a | Qualquer membro; o banco checa a permissão |
| | pastoralInsightsAction | ctx + admin | consultas + RPC | n/a | Erro nas consultas vira exceção sem tratamento (BE-015) |
| | draftChordsAction | ctx + can(repertoire.manage) | RPC | n/a | OK |
| attendance/actions.ts | selfCheckInAction | ctx + RLS/trigger de janela | attendance_records | insert | OK |
| | leaderCheckInAction | ctx + can(attendance.record.others) | attendance_records | insert | OK |
| | removeAttendanceAction | ctx + can | attendance_records | **sim** | OK |
| availability/actions.ts | declareUnavailabilityAction | ctx (sempre a própria pessoa) | unavailabilities | insert | OK |
| | removeUnavailabilityAction | ctx + RLS | unavailabilities | **não** | BE-006 |
| cells/actions.ts | createCellAction | can(cell.manage) | cell_groups | insert | OK |
| | addCellMemberAction | ctx + RLS | cell_members | insert | OK |
| | removeCellMemberAction | ctx + RLS | cell_members | **sim** | OK |
| | recordMeetingAction | ctx + RLS | cell_meetings, cell_meeting_attendance | parcial | BE-007 (compensação sem transação) |
| | deactivateCellAction | can | cell_groups | **não** | BE-006 |
| churches/actions.ts | createChurchAction | requireUser + rate limit 3/dia | RPC create_church | n/a | OK |
| | acceptInvitationAction | requireUser + rate limit (usuário+IP) | RPC accept_invitation | n/a | Erro genérico; OK |
| | joinWithCodeAction | requireUser + rate limit | RPC request_church_join / accept_invitation | n/a | OK |
| | switchChurchAction | requireUser + `listMyChurches` | church_memberships | n/a | OK |
| content/actions.ts | createContentAction | can(content.publish.*) | announcements_and_devotionals | insert | OK |
| | setContentStatusAction | ctx + RLS | idem | **sim** | OK |
| | respondToContentAction | ctx + RLS | content_responses | **não** no delete | BE-006 |
| contributions/actions.ts | createPixChargeAction | ctx + rate limit 5/h | pix_charges (usuário) + service role para gravar dados do provedor + POST MP | n/a | BE-009, BE-012 |
| | refreshChargeAction | ctx + RLS (leitura) | pix_charges + GET MP | n/a | OK |
| | reviewPixKeyChargeAction | can(finance.manage) + RPC | review_pix_key_charge | n/a | OK |
| | refundChargeAction | can(finance.manage) + rate limit | pix_charges + POST refund | n/a | OK: `X-Idempotency-Key = refund-<chargeId>` |
| contributions/settings-actions.ts | savePixKeyAction | can(finance.manage) + rate limit | church_pix_keys (upsert, RLS admin) | n/a | OK |
| | removePixKeyAction | can + RLS | church_pix_keys | **não** | BE-006 |
| | disconnectMercadoPagoAction | can(finance.manage) → service role | church_mercadopago_accounts | **não** | Autorização prévia OK |
| events/actions.ts | createEventAction / addSessionAction | can(event.manage) + RPC | create_event, add_event_session | n/a | OK |
| families/actions.ts | createFamilyAction / addFamilyMemberAction | can(family.manage) | families, family_members | insert | OK |
| | removeFamilyMemberAction / deleteFamilyAction | can | idem | **não** | BE-006 |
| finance/actions.ts | createCategoryAction / createEntryAction | can(finance.manage) | finance_* | insert | OK |
| | voidEntryAction | can | finance_entries | **sim** (`is voided_at null`) | OK, idempotente |
| identity/actions.ts | signInAction | rate limit IP+e-mail 5/min | Supabase Auth | n/a | Mensagem única (sem enumeração) |
| | signUpAction | rate limit IP 5/h | Supabase Auth | n/a | OK |
| | requestPasswordResetAction | rate limit 3/h | Supabase Auth | n/a | OK |
| | signInWithGoogleAction | rate limit | Supabase OAuth (PKCE) | n/a | OK |
| | setSignupIntentAction | sessão (`updateUser`) | user_metadata | n/a | Só afeta telas; OK |
| | updatePasswordAction | `getUser()` + rate limit | Supabase Auth | n/a | Encerra as outras sessões; OK |
| | signOutAction / switchAccountAction | — | Supabase Auth | n/a | `safeNextPath`; OK |
| members/actions.ts | inviteMemberAction | can(member.invite) + rate limit | church_invitations (só o hash do token) | insert | OK |
| | revokeInvitationAction / decideJoinRequestAction / changeMemberRoleAction / setMemberStatusAction | can | church_invitations, church_memberships | **sim** | OK |
| | rotateJoinLinkAction / disableJoinLinkAction | can + RPC | RPC | n/a | OK |
| ministries/actions.ts | createMinistryAction | can(ministry.create) | ministries | insert | OK |
| ministries/member-actions.ts | add/update/remove MinistryMember, setMinistryPermissionAction | can(…, ministryId) + guard no banco | ministry_memberships, ministry_permissions | update/remove **sim**; delete de permissão **não** | Anti-escalada no banco; OK |
| notifications/actions.ts | markNotificationRead / markAll / setNotificationPreference | ctx + RLS | notifications, notification_preferences | **não** (impacto nulo) | OK |
| | savePushSubscriptionAction / removePushSubscriptionAction | ctx + RPC SECURITY DEFINER | push_subscriptions | n/a | BE-003, BE-017 |
| prayer/actions.ts | createPrayerAction | ctx + rate limit | RPC create_prayer_request | n/a | OK |
| | setPrayingAction | ctx + RLS | prayer_interactions | **não** | BE-006 |
| | moderatePrayerAction | ctx + RPC (checa autor, admin ou manage_content) | RPC | n/a | OK |
| repertoire/actions.ts | createSongAction | can(repertoire.manage) + RPC `create_song` (transacional) | songs, song_versions, song_sources | n/a | BE-001 (bypass de `public_domain` via RPC direto) |
| | updateVersionChordsAction | can + RLS | song_versions | **sim** | OK |
| repertoire/library-actions.ts | addLibrarySongAction | can + RPC + update separado | songs | **não** | BE-007 |
| repertoire/library-org-actions.ts | setFavoriteSongAction | ctx + RLS | song_favorites | **não** | BE-006 |
| | createCollectionAction | can | song_collections | insert | OK |
| | setSongInCollectionAction | can | song_collection_items | **não** | `position` por contagem: corrida possível (LOW, incluída em BE-007) |
| repertoire/ai-actions.ts | accept/discardRepertoireDraftAction | can(setlist.manage) + RPC | ai_accept/discard_repertoire_run | n/a | `eventId` serve só para `revalidatePath` (INFO) |
| repertoire/finder-actions.ts | findSongByLinkAction | can(repertoire.manage) + rate limit 30/h | fetch externo + song_imports | insert do log | BE-002 |
| | searchSongsAction | ctx + rate limit 120/h | songs + catálogo local | n/a | OK |
| rsvp/actions.ts | setRsvpAction | ctx + RLS (upsert) | event_rsvps | n/a | Idempotente; OK |
| schedules/actions.ts | addLineupAction / publishLineupAction | can(schedule.*) + trigger | event_lineup | publish **sim** | OK |
| | removeLineupAction | ctx + can por ministério lido do banco | event_lineup | **não** | BE-006 |
| | respondLineupAction | ctx + RLS | event_lineup | **sim** | OK |
| security/actions.ts | start/confirmTotpEnrollment, verifyMfaChallenge, removeTotpFactor | requireUser + Supabase Auth | auth.mfa_* | n/a | BE-014 (sem rate limit próprio na verificação TOTP) |
| settings/actions.ts | updateProfile / updateChurch / resolveDsr | requireUser / can | profiles, churches, data_subject_requests | **sim** | OK |
| | createDsrAction | ctx + rate limit 5/dia | data_subject_requests | insert | OK |
| | setChurchAiAction | can + RPC | set_church_ai | n/a | OK |
| setlists/actions.ts | addToSetlistAction | can + RPC | add_to_setlist | n/a | OK |
| | removeFromSetlistAction | can + RLS + RPC reorder | event_setlist | **sim** no delete | BE-007 (delete e reordenação em passos separados) |
| | moveInSetlistAction | can + RPC reorder | event_setlist | RPC valida o conjunto | Ler, modificar e gravar sem trava; o RPC recusa conjunto divergente (OK) |
| visitors/actions.ts | create / setStatus / addFollowup / deleteVisitor | can(visitor.*) | visitors, visit_followups | setStatus e delete **sim**; update de status no followup **não** | BE-007 |

### Uso de service role (`src/lib/supabase/admin.ts`, com `import "server-only"`)

| Chamador | Verificação prévia | Avaliação |
|---|---|---|
| `lib/security/rate-limit.ts` (`rate_limit_hit`) | Não se aplica (infraestrutura) | OK; RPC revogado de `authenticated` |
| `contributions/provider-writes.ts` | Chamado depois de `ctx` (cobrança criada pelo próprio usuário via RLS) ou a partir do webhook assinado; sempre filtra `church_id + id` | OK |
| `contributions/mp-accounts-store.ts` | callback (mesmo usuário, mesma igreja, `finance.manage`), disconnect (`can`), sync (`church_id` da cobrança) | OK |
| `notifications/delivery-store.ts` | Só o cron autenticado | OK |
| `repertoire/ai-store.ts` | Só o cron autenticado; RPCs restritos a `service_role` | OK |

## 5. Achados

### BE-001 — Declaração de direitos e `public_domain` contornáveis chamando o RPC `create_song` direto
- **Categoria:** Autorização / regra de negócio (direitos autorais)
- **Severidade:** MEDIUM
- **Arquivo:linha:** `supabase/migrations/20261130000200_song_finder.sql:159-192`; `src/modules/repertoire/schemas.ts:290-291`
- **Descrição:** O Zod da action só aceita `origin` em `user_provided|licensed|authorized|own` e exige `rightsConfirmed: true`. Já o RPC `create_song` está liberado (`grant execute`) para `authenticated` e aceita `p_origin = 'public_domain'`. Nesse caso a confirmação de direitos é dispensada e `redistribution_allowed` fica `true`. O trigger `song_rights_guard` também libera `public_domain`. O comentário do schema ("public_domain só vem do servidor") não é garantido pelo banco.
- **Evidência:**
  ```sql
  if p_origin <> 'public_domain' and not coalesce(p_rights_confirmed, false) then raise exception ...
  ...
  p_origin = 'public_domain', v_actor)   -- redistribution_allowed
  grant execute on function public.create_song(...) to authenticated;
  ```
- **Como reproduzir:** um usuário com `manage_repertoire` chama, com o JWT dele, `POST /rest/v1/rpc/create_song` passando `{"p_church":"<id>","p_title":"X","p_artist":null,"p_key":"G","p_chordpro":"...","p_origin":"public_domain"}`. A música é criada sem declaração de direitos e marcada como redistribuível.
- **Impacto:** cifras protegidas por direito autoral ficam registradas como domínio público, sem trilha de quem declarou os direitos. Há risco jurídico e de auditoria (Gate de repertório).
- **Causa provável:** a regra foi colocada só na camada TypeScript.
- **Recomendação:** no banco, recusar `public_domain` vindo de `authenticated`. Uma opção é uma função separada, restrita a `service_role` ou chamada só pela action da biblioteca, que valida o id do catálogo. Outra é exigir que `p_source_type = 'library'` combine com um catálogo conhecido. Adicionar teste pgTAP.
- **Dependências:** RLS de `songs`; `addLibrarySongAction`.
- **Status:** COMPROVADO (leitura de SQL e grants; não executado contra o banco).

### BE-002 — O timeout do importador de músicas é de inatividade, não total: um servidor lento prende a função
- **Categoria:** Timeouts / disponibilidade (busca externa)
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/modules/repertoire/import/safe-fetch.ts:94-103,127`
- **Descrição:** O comentário promete "8 s no total". Na prática, `RequestOptions.timeout` define só o *idle timeout* do socket: cada byte recebido reinicia o relógio. Não existe `setTimeout` global nem `AbortSignal` pelo `deadline`. Um site que envia 1 byte a cada poucos segundos mantém a função viva até o `maxDuration` da plataforma, ou até 1,5 MB.
- **Evidência:**
  ```ts
  const options: RequestOptions = { method: "GET", lookup: guardedLookup, headers: {...}, timeout: remaining };
  ...
  req.on("timeout", () => { req.destroy(); reject(new PageFetchError("timeout")); });
  ```
  Experimento local (Node, `http.request` com `timeout: 1000`, servidor enviando 1 byte a cada 500 ms, 8 vezes): `{"timeoutOption":1000,"elapsedMs":4023,"timedOut":false}`. A requisição durou 4× o "timeout" sem disparar.
- **Como reproduzir:** um gerente de repertório cola o link de uma página pública própria que responde `200 text/html` e envia um byte a cada 5 s.
- **Impacto:** funções presas por minutos, custo e esgotamento de concorrência. O rate limit (30/h por usuário) atenua, mas não elimina.
- **Causa provável:** confusão entre o timeout de socket e o prazo total.
- **Recomendação:** em `once()`, criar um `setTimeout(() => req.destroy(new PageFetchError("timeout")), remaining)` e limpá-lo em `end`/`error`, ou usar `AbortSignal.timeout(remaining)` via `signal` no `request`.
- **Dependências:** `findSongByLinkAction`, adaptadores do YouTube e do Spotify.
- **Status:** COMPROVADO (experimento local da semântica + leitura de código).

### BE-003 — SSRF cego: o endpoint de push é qualquer URL https e o cron faz POST para ela
- **Categoria:** Segurança / requisição externa
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/modules/notifications/preferences.ts:24-25`; `supabase/migrations/20261126001700_push_subscription_fns.sql:7`; `src/lib/notifications/push.ts:176-181`
- **Descrição:** Tanto a action quanto o RPC aceitam como endpoint qualquer `https://...` com até 500 caracteres, inclusive IP literal ou host interno. O cron `/api/cron/deliver` chama `web-push.sendNotification` para esse endpoint sem nenhum filtro de endereço, ao contrário do importador, que tem `address-guard`.
- **Evidência:**
  ```ts
  const HttpsEndpoint = z.string().url().max(500).refine((v) => v.startsWith("https://"), ...);
  ```
  ```sql
  if p_endpoint !~ '^https://[^[:space:]]+$' or char_length(p_endpoint) not between 20 and 500 ...
  ```
- **Como reproduzir:** um membro chama `savePushSubscriptionAction({endpoint:"https://10.0.0.5:8443/qualquer", p256dh:"<20+>", auth:"<8+>"})`. Quando surgir uma notificação para ele, o trabalhador faz um POST de servidor para esse destino.
- **Impacto:** o servidor vira um proxy de POST (SSRF cego) para hosts internos ou de terceiros. Na Vercel o alcance interno é limitado, mas o padrão contradiz a política de SSRF do próprio projeto. Também permite gerar tráfego de saída para terceiros.
- **Causa provável:** a validação foi pensada para o formato, não para o destino.
- **Recomendação:** aceitar só hosts de push conhecidos (`fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.notify.windows.com`, `web.push.apple.com`) no Zod e no RPC. Opcionalmente, reaproveitar `isPublicAddress` no envio.
- **Dependências:** BE-017.
- **Status:** COMPROVADO (leitura de código; envio não executado).

### BE-004 — O e-mail (Resend) não tem timeout nem chave de idempotência; o lease de 5 min pode reenviar
- **Categoria:** Idempotência / timeouts / concorrência
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/lib/notifications/email.ts:143-151`; `supabase/migrations/20261126001600_retention_and_delivery.sql:93`; `src/app/api/cron/deliver/route.ts` (sem `maxDuration`)
- **Descrição:** `sendEmail` faz `fetch` sem `signal` (e o `fetch` do Node não tem timeout padrão curto) e sem o cabeçalho `Idempotency-Key`. O lote processa até 25 itens em sequência. O `claim` reaproveita itens em `sending` com mais de 5 minutos. Se uma execução passar de 5 min, por lentidão do Resend ou do push, ou se a função morrer depois do envio e antes do `complete()`, outra execução reivindica o mesmo item e reenvia.
- **Evidência:**
  ```ts
  response = await fetchImpl("https://api.resend.com/emails", { method: "POST", headers: {...}, body: ..., cache: "no-store" });
  ```
  ```sql
  or (d.status = 'sending' and d.claimed_at < now() - interval '5 minutes')
  ```
- **Como reproduzir:** a API do Resend demora (ou a função é encerrada) depois de aceitar o envio; o agendador chama de novo e o mesmo `delivery_id` é reivindicado e enviado outra vez.
- **Impacto:** e-mails duplicados para membros e risco de a função ficar presa até o limite da plataforma.
- **Recomendação:** usar `AbortSignal.timeout(10_000)` no `sendEmail`; enviar `Idempotency-Key: <delivery_id>` (o Resend aceita); definir `export const maxDuration` coerente e reduzir o lote, ou interromper o laço ao se aproximar do prazo.
- **Dependências:** BE-005.
- **Status:** COMPROVADO (ausência de `signal` e de cabeçalho no código); a duplicação em produção é HIPÓTESE (depende de latência).

### BE-005 — O cron de entrega não fixa `maxDuration` e não tem nenhum agendador declarado no repositório
- **Categoria:** Cron / operação
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/api/cron/deliver/route.ts`; `vercel.json` (sem `crons`)
- **Descrição:** `vercel.json` só define `regions`. Os dois crons dependem de um agendador externo que não está no repositório (a migration de retenção só agenda `run_retention`). Se esse agendador não existir, a fila de e-mail e push e o repertório por IA nunca rodam, e isso não aparece em lugar nenhum.
- **Evidência:** `vercel.json`: `{"$schema": "...", "regions": ["pdx1"]}`.
- **Recomendação:** declarar o agendamento (Vercel Cron ou `pg_cron` + `pg_net`) em código ou documentar o procedimento; definir `maxDuration` em `deliver`.
- **Status:** COMPROVADO (no repositório); a configuração em produção não foi verificada.

### BE-006 — Deletes e updates retornam `ok` mesmo quando a RLS filtra e 0 linhas são afetadas
- **Categoria:** Persistência / resultado inconsistente
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/availability/actions.ts:37`; `src/modules/families/actions.ts:47,59`; `src/modules/cells/actions.ts:81`; `src/modules/schedules/actions.ts:48-50`; `src/modules/contributions/settings-actions.ts:221`; `src/modules/prayer/actions.ts:32`; `src/modules/content/actions.ts:75`; `src/modules/repertoire/library-org-actions.ts:147,184`; `src/modules/ministries/member-actions.ts:72-73`; `src/modules/visitors/actions.ts:62`
- **Descrição:** A RLS filtra UPDATE e DELETE em silêncio. Essas actions não usam `.select("id")` para checar se algo foi afetado e devolvem sucesso quando nada mudou. Outras actions do projeto (`removeAttendanceAction`, `setContentStatusAction`, `voidEntryAction`) já seguem o padrão correto.
- **Evidência:**
  ```ts
  const { error } = await supabase.from("unavailabilities").delete().eq("church_id", ctx.churchId).eq("id", parsed.data.id);
  if (error) return fromPostgrestError(error);
  revalidatePath("/disponibilidade");
  return ok({ removed: true });
  ```
- **Como reproduzir:** chamar `removeUnavailabilityAction({id:"<uuid de outra pessoa>"})`: o retorno é `{ok:true}` e nada é apagado.
- **Impacto:** a interface informa sucesso falso, o que é ruim para a confiança e para o suporte. Não há vazamento de dados.
- **Recomendação:** padronizar `.select("id")` e devolver `NOT_FOUND`/`FORBIDDEN` quando o resultado for 0 linhas.
- **Status:** COMPROVADO (leitura de código).

### BE-007 — Operações em vários passos sem transação (compensação manual que pode falhar em silêncio)
- **Categoria:** Transações / consistência
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/repertoire/library-actions.ts:100-123`; `src/modules/cells/actions.ts:58-69`; `src/modules/setlists/actions.ts:29-39`; `src/modules/visitors/actions.ts:52-62`; `src/modules/repertoire/library-org-actions.ts:180-181`
- **Descrição:**
  - `addLibrarySongAction`: `create_song` (transacional) é seguido de um `update copyright_notice` separado. O update não confere linhas afetadas, e a compensação (`deleted_at`) também não confere erro. Se o processo cair entre os dois passos, a música CC fica sem crédito, o que a licença proíbe.
  - `recordMeetingAction`: insere a reunião e depois as presenças. Em caso de erro, o delete compensatório não é conferido.
  - `removeFromSetlistAction`: o delete é confirmado e depois `reorder_setlist`. Se a reordenação falhar (por exemplo, uma inserção concorrente), a action devolve erro embora o item já tenha sido removido.
  - `addFollowupAction`: o update de status do visitante é ignorado.
  - `setSongInCollectionAction`: `position` vem de `count`, o que causa corrida entre requisições concorrentes (posições repetidas).
- **Evidência:**
  ```ts
  const { error: noticeError } = await supabase.from("songs").update({ copyright_notice: song.copyrightNotice }).eq("church_id", ctx.churchId).eq("id", songId);
  if (noticeError) { await supabase.from("songs").update({ deleted_at: ... })...; return fromPostgrestError(noticeError); }
  ```
- **Recomendação:** acrescentar `p_copyright_notice` ao `create_song`; criar um RPC `record_cell_meeting` transacional; criar um RPC `remove_from_setlist` que apague e reordene numa só transação.
- **Status:** COMPROVADO (leitura de código).

### BE-008 — Webhook do Mercado Pago sem janela de tempo (`ts`) e sem registro de replay
- **Categoria:** Webhook / replay
- **Severidade:** LOW
- **Arquivo:linha:** `src/lib/payments/mercadopago-signature.ts:16-33`; `src/app/api/webhooks/mercadopago/route.ts:23-31`
- **Descrição:** O `ts` entra no HMAC, mas nunca é comparado com a hora atual. Uma notificação capturada pode ser reenviada indefinidamente. Além disso, se a query não trouxer `data.id`, a assinatura é calculada sem o id e o `dataId` usado vem do corpo, que não está assinado.
- **Evidência:**
  ```ts
  const dataId = url.searchParams.get("data.id") ?? (body.success ? (body.data.data?.id ?? null) : null);
  const valid = verifyMercadoPagoSignature({ ..., dataId: url.searchParams.get("data.id"), secret });
  ```
- **Impacto:** baixo. O status sempre vem da API com a credencial da igreja, e a transição é otimista e idempotente. Um replay só provoca reconsultas, mas uma assinatura capturada sem `data.id` permitiria disparar a sincronização de qualquer `id`.
- **Recomendação:** recusar quando `|now - ts| > 5 min`; exigir `data.id` na query (o Mercado Pago sempre envia) e recusar a assinatura sem id.
- **Status:** COMPROVADO (leitura de código).

### BE-009 — Pix criado no Mercado Pago pode ficar órfão quando `attachProviderPayment` falha
- **Categoria:** Consistência com o provedor
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/contributions/actions.ts:71-86`
- **Descrição:** Se `createPixPayment` der certo e a gravação local (`attachProviderPayment`) falhar, o `catch` marca a cobrança como `cancelled`, mas o pagamento continua aberto no Mercado Pago por 30 min. O webhook depois responde `unknown_payment`, porque o `provider_payment_id` não foi gravado. O usuário não recebeu o QR, então o risco de pagamento real é pequeno, mas a cobrança no provedor fica sem cancelamento.
- **Recomendação:** gravar o `provider_payment_id` antes de qualquer outro passo (ou repetir a gravação), ou cancelar o pagamento no Mercado Pago (`PUT /v1/payments/{id}` com `status: cancelled`) no `catch`.
- **Status:** HIPÓTESE (depende de falha do banco entre as duas chamadas).

### BE-010 — A quota diária de IA da igreja é consumida antes da checagem de permissão no banco
- **Categoria:** Rate limit / abuso
- **Severidade:** LOW
- **Arquivo:linha:** `src/lib/ai/orchestrator.ts:53-80`
- **Descrição:** `allow("ai:church:<id>", 60, 86400)` roda antes de `ai_begin_schedule_run`, que é quem exige `manage_schedule`. Quem tem só `view_availability` passa pela coleta (o RPC `get_ministry_availability` aceita essa permissão) e consome a quota da igreja, até 10 vezes por hora, antes de ser recusado.
- **Recomendação:** chamar `ai_begin_schedule_run` (ou um `can(ctx,"schedule.edit",ministry)`) antes de incrementar a quota da igreja.
- **Status:** COMPROVADO (leitura de código + SQL).

### BE-011 — O job de repertório não tem trava contra execuções concorrentes e pode estourar `maxDuration`
- **Categoria:** Cron / concorrência / custo
- **Severidade:** LOW
- **Arquivo:linha:** `src/lib/ai/repertoire.ts:76-110`; `supabase/migrations/20261127000300_ai_repertoire.sql:15-33`
- **Descrição:** `ai_repertoire_due_sessions` não reserva as sessões. Duas chamadas simultâneas processam as mesmas sessões e pagam IA duas vezes. No pior caso, 10 sessões × (3 tentativas × 30 s + backoff) passam de 300 s. Erros que não são de IA (por exemplo, falha em `store.record`) abortam o lote inteiro.
- **Recomendação:** trava (`pg_try_advisory_lock`) ou reserva de sessão com `FOR UPDATE SKIP LOCKED`; orçamento de tempo dentro do laço.
- **Status:** HIPÓTESE (depende do agendador).

### BE-012 — Cobranças podem ser criadas direto via PostgREST, sem o rate limit da action
- **Categoria:** Abuso
- **Severidade:** LOW
- **Arquivo:linha:** `supabase/migrations/20261126001100_pix_charges.sql:36,41`
- **Descrição:** `grant insert (church_id, membership_id, purpose, amount_cents)` para `authenticated` permite inserir intenções `pending` à vontade, sem passar pelo limite de 5/h da action. Não há impacto financeiro (não há QR nem provedor), mas é possível poluir os dados.
- **Recomendação:** criar a intenção por um RPC com limite, ou revogar o insert direto e gravar pelo servidor.
- **Status:** COMPROVADO (leitura de grants).

### BE-013 — Webhook responde 200 em `mismatch` e `not_connected` sem log
- **Categoria:** Observabilidade
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/contributions/sync.ts:16-23`; `src/app/api/webhooks/mercadopago/route.ts:37-38`
- **Descrição:** Uma divergência de valor ou de referência (indício de fraude ou de bug) e a perda da conexão Mercado Pago (token vencido) viram 200 silencioso. O provedor não reenvia e ninguém é avisado.
- **Recomendação:** `console.warn` estruturado (sem dados pessoais) para `mismatch` e `not_connected`, e um alerta para a administração.
- **Status:** COMPROVADO.

### BE-014 — A verificação de TOTP não tem rate limit da aplicação
- **Categoria:** Autenticação
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/security/actions.ts:45-56`
- **Descrição:** `verifyMfaChallengeAction` e `confirmTotpEnrollmentAction` não chamam `allow()`. A proteção contra força bruta do código de 6 dígitos depende só dos limites do Supabase Auth.
- **Recomendação:** `allow("mfa:<userId>", 10, 900)`.
- **Status:** HIPÓTESE (o limite do Supabase Auth em produção não foi verificado).

### BE-015 — Actions que lançam exceção em vez de devolver `Result`
- **Categoria:** Tratamento de exceções
- **Severidade:** INFO
- **Arquivo:linha:** `src/modules/ai-assist/actions.ts:152`; `src/modules/repertoire/finder-actions.ts:128`; vários `z.string().uuid().parse(data)` (por exemplo `events/actions.ts:27`, `ministries/actions.ts:24`); `contributions/actions.ts:41` (`InsertedRow.parse`)
- **Descrição:** Falhas em consultas auxiliares ou em formatos inesperados viram exceção sem tratamento. O Next.js mascara a mensagem em produção, então não há vazamento, mas o cliente recebe um erro genérico fora do contrato `Result`.
- **Recomendação:** usar `safeParse` e `try/catch` com `fail("INTERNAL", ...)` nos pontos de borda.
- **Status:** COMPROVADO.

### BE-016 — `/api/me/export` ignora erros das consultas
- **Categoria:** Persistência / LGPD
- **Severidade:** INFO
- **Arquivo:linha:** `src/app/api/me/export/route.ts:10-36`
- **Descrição:** Um erro em qualquer consulta vira `[]` ou `null` e o titular recebe uma exportação incompleta como se estivesse completa.
- **Recomendação:** devolver 500 (ou um campo `errors`) quando alguma consulta falhar.
- **Status:** COMPROVADO.

### BE-017 — `save_push_subscription` reatribui um endpoint existente a outro usuário
- **Categoria:** Integridade
- **Severidade:** INFO
- **Arquivo:linha:** `supabase/migrations/20261126001700_push_subscription_fns.sql:12`
- **Descrição:** `on conflict (endpoint) do update set user_id = v_actor` permite que quem conheça o endpoint de outra pessoa (um valor difícil de obter) o assuma. Isso só é relevante junto com o vazamento do endpoint.
- **Recomendação:** só atualizar quando `user_id = v_actor`, ou apagar e recriar ao trocar de conta no mesmo navegador.
- **Status:** COMPROVADO (leitura de SQL); o impacto é HIPÓTESE.

### BE-018 — O timeout da IA não cobre a leitura do corpo
- **Categoria:** Timeouts
- **Severidade:** INFO
- **Arquivo:linha:** `src/lib/ai/client.ts:238-271`
- **Descrição:** `clearTimeout(timer)` roda no `finally` assim que os cabeçalhos chegam, e o `response.json()` seguinte fica sem prazo.
- **Recomendação:** limpar o timer só depois de ler o corpo.
- **Status:** COMPROVADO (leitura de código).

### BE-019 — `clientFingerprint` confia no primeiro valor de `x-forwarded-for`
- **Categoria:** Rate limit
- **Severidade:** INFO
- **Arquivo:linha:** `src/lib/security/rate-limit.ts:7-11`
- **Descrição:** Na Vercel o cabeçalho é reescrito pela plataforma, o que torna o uso seguro. Fora dela (self-host) o valor seria falsificável, o que anularia os limites por IP no login e no cadastro.
- **Recomendação:** documentar a dependência ou preferir o `x-real-ip` da plataforma.
- **Status:** HIPÓTESE (depende do ambiente).

### BE-020 — Rate limit em janela fixa
- **Categoria:** Rate limit
- **Severidade:** INFO
- **Arquivo:linha:** `supabase/migrations/20261126000500_community_audit_privacy.sql:231-242`
- **Descrição:** É atômico (upsert), mas em janela fixa: perto da virada da janela é possível chegar a 2× o limite. Fora de produção o limite falha aberto (`NODE_ENV !== "production"`), o que é intencional.
- **Status:** COMPROVADO; aceitável.

### BE-021 — `acceptRepertoireDraftAction` não confere se o `eventId` corresponde ao `runId`
- **Categoria:** Validação
- **Severidade:** INFO
- **Arquivo:linha:** `src/modules/repertoire/ai-actions.ts:11-20`
- **Descrição:** O `eventId` serve só para `revalidatePath`. Um valor errado revalida a página errada e não traz problema de segurança.
- **Status:** COMPROVADO.

## 6. Verificado e OK

- **Entrada:** todas as actions e handlers usam Zod `.strict()` com limites de tamanho (ChordPro até 64 KB, notas da IA até 3.000 caracteres, URL até 2048, slots ≤ 12, `/api/vitals` com 1 KB). O webhook não é strict de propósito, e o corpo dele não é confiado.
- **Tenant:** `church_id` sempre vem de `resolveChurchContext()`. O cookie `iq_church` é só uma preferência, e o vínculo ativo é revalidado a cada requisição (`listMyChurches`). Admin passa pelo portão de MFA (`mfaGate`).
- **Auth:** `getUser()` em todos os pontos; nenhum `getSession()` em `src/`.
- **Client do usuário:** em todas as actions que dependem da RLS, a query usa `createSupabaseServerClient()`. O service role está restrito aos cinco módulos listados na seção 4.
- **Cron:** `Bearer CRON_SECRET` comparado com `timingSafeEqual` (com checagem de tamanho), 503 se o segredo tiver menos de 16 caracteres, `no-store`.
- **Webhook do Mercado Pago:** HMAC-SHA256 sobre o manifesto oficial, `v1` em hex com 64 caracteres, comparação em tempo constante, 503 sem segredo, 500 para provocar reenvio. O status sempre vem da API com a credencial da igreja dona, depois de conferir `external_reference` e valor. A transição é otimista (`eq status from`) e os estados finais não voltam. Duas chamadas iguais produzem `updated` e depois `unchanged`.
- **OAuth do Mercado Pago:** `state` aleatório (24 bytes), PKCE S256, cookie httpOnly/SameSite=Lax com path restrito, 10 min de validade e `secure` em https. No retorno, o `state` é comparado em tempo constante, e o usuário, a igreja e `finance.manage` são revalidados. O cookie é apagado em todos os caminhos. Tokens cifrados com AES-256-GCM; nem o código nem os tokens vão para o log.
- **Mercado Pago (chamadas):** `AbortSignal.timeout(15s)`; `X-Idempotency-Key` com uma chave por cobrança na criação e `refund-<chargeId>` no estorno; id de pagamento validado (`^\d{1,20}$`) antes de entrar na URL; status desconhecido vira `pending`.
- **API da Bíblia:** allowlist de traduções, URL montada só com números, `AbortSignal.timeout(8s)`, resposta validada (livro e capítulo conferidos).
- **SSRF do importador:** só https na porta 443; endereço validado no `lookup` do socket (cobre DNS rebinding e redirecionamentos); até 3 saltos; 1,5 MB descomprimido (protege contra zip bomb); só tipos `text/*`; IPv4 e IPv6 privados e reservados bloqueados, com IPv4 mapeado em IPv6 tratado. A ressalva do timeout está em BE-002.
- **IA:** retry com backoff, jitter e disjuntor; a IA só gera rascunhos (o aceite é humano, via RPC); números das sugestões pastorais conferidos; letra conferida na cifra; pseudonimização na escala.
- **Rate limit:** atômico (`INSERT ... ON CONFLICT DO UPDATE ... RETURNING`), RPC revogado de `authenticated` e liberado só para `service_role`, falha fechado em produção.
- **Erros:** `fromPostgrestError` não expõe SQL (só mensagens de trigger em pt-BR, filtradas). Os logs registram códigos e nomes, sem tokens, corpos ou e-mails.
- **Redirecionamentos:** `safeNextPath` no callback do Auth, no login, no cadastro e no OAuth.
- **CSV:** neutraliza injeção de fórmula.
- **E-mail:** escapa HTML; o link só pode ser caminho interno.
- **Atomicidade:** `create_song` (música + versão + fonte), `create_prayer_request`, `reorder_setlist` (recusa conjunto divergente e checa `row_count` contra filtragem silenciosa da RLS).
- **revalidatePath:** caminhos coerentes com as telas afetadas em todas as actions de escrita.

## 7. Prioridade sugerida

1. BE-003 (allowlist de endpoint de push) e BE-001 (`public_domain` só pelo servidor), ambos com teste pgTAP.
2. BE-002 e BE-004 (prazo total e idempotência nas chamadas externas).
3. BE-006 e BE-007 (padronizar a checagem de linhas afetadas e transformar as operações em vários passos em RPCs).
4. BE-008, BE-010, BE-013 e o restante.
