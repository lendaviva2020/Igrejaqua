# 13 — Roadmap de remediação

Nenhuma correção foi feita nesta fase. Este roadmap depende de aprovação do responsável.
Os IDs `IQ-xxx` estão em `12_FINDINGS_REGISTER.md`. Cada correção de banco deve ser migration nova, testada nos dois modos (`supabase/tests/run.sh`) antes de ir para produção.

## Ordem recomendada e dependências

```mermaid
flowchart LR
  T[IQ-010 tests.denied com SQLSTATE] --> P0a[IQ-001 escalada membership_id]
  T --> P0b[IQ-002 MFA no banco]
  CI[IQ-007 CI mínimo] --> P1[demais P1]
  P0c[IQ-003 parser de dinheiro]
  P0d[IQ-004 DoS do importador]
  P0e[IQ-011 redirecionamento aberto]
  P0a --> GR[IQ-021 grants por coluna]
  P0b --> RL[IQ-015 limites no banco]
```

Primeiro corrigir o helper de teste (IQ-010), porque as correções de RLS dos itens P0 precisam de testes de negação que falhem pelo motivo certo.

## P0 — riscos imediatos (fazer antes de abrir para novas igrejas)

| Ordem | Item | O que fazer | Depende de | Esforço |
|---|---|---|---|---|
| 1 | IQ-010 | `tests.denied` passa a receber o SQLSTATE esperado (42501, 23514…) e falha se o erro for outro; revisar os 177 usos | — | M |
| 2 | IQ-001 | Trocar o GRANT UPDATE de `ministry_memberships` por GRANT por coluna (sem `membership_id`, `church_id`, `ministry_id`) e/ou gatilho que proíba mudar esses campos; incluir `ministry_memberships` na auditoria; teste de regressão do ataque | 1 | P |
| 3 | IQ-002 | Exigir `aal2` no banco para admins: função `private.mfa_ok(church)` usada nas policies e RPCs de escrita sensível (chave Pix, financeiro, papéis, MP), lendo `auth.jwt()->>'aal'`; cobrar MFA também em `/api/ai/*` | 1 | M |
| 4 | IQ-003 | Um único parser de dinheiro: aceitar "10,50", "10.50" e "1.250,00" (ponto como milhar só com 3 dígitos depois); mostrar o valor final antes de gerar o Pix; testes com ponto | — | P |
| 5 | IQ-004 | Limite total de tempo real (AbortSignal com deadline) no `safe-fetch`; regex do importador lineares (sem `[^>]+` com sufixo variável) ou parser sem backtracking; teto de tamanho menor para HTML | — | M |
| 6 | IQ-011 | `safeNextPath`: rejeitar quando o caminho normalizado começar com `//`; teste com `/.//evil.com`, `/%2e//evil.com` | — | P |

## P1 — segurança, integridade e funcionalidades essenciais

| Item | O que fazer | Depende de |
|---|---|---|
| IQ-007 | CI no GitHub Actions: `npm ci`, `npm run check`, `npm run build`, testes SQL num Postgres de serviço, E2E pública; Node igual ao de produção; branch protection na `main` | — |
| IQ-012 | Agendar `/api/cron/deliver` e `/api/cron/repertoire` (Vercel Schedules ou `pg_cron` + `pg_net`), criar `CRON_SECRET` na Vercel, `maxDuration` nas rotas | — |
| IQ-005 | `app/global-error.tsx` + `error.tsx` por grupo de rota, em português, com "Tentar de novo"; layout `(app)` tolerante a falha da contagem de notificações | — |
| IQ-008 | Palco: ignorar `touchstart` vindo dos controles (checar `event.target`) | — |
| IQ-013 | `ai_finish_run` só aceita `generated`/`error` do cliente; `validated` só pelo servidor (service role) ou recalculado no banco; tokens ≥ 0 com teto | 1 |
| IQ-014 | Checar permissão do tipo antes de contar a cota; cota por pessoa além da por igreja | 1 |
| IQ-015 | Limites de taxa no banco para inserts diretos (`pix_charges`, `churches`, `prayer_requests`), via função de rate limit chamada em gatilho/policy | 1 |
| IQ-016 | Validar a configuração do Auth (rate limits, proteção de senha vazada — DB-016) e repassar o IP real do usuário; limite de tentativas no TOTP | — |
| IQ-017 | Regra de direitos dentro de `create_song`: `public_domain` só por caminho do servidor (parâmetro separado não exposto, ou checagem de catálogo) | 1 |
| IQ-019 | Helpers de permissão de ministério conferem `churches.status = 'active'` | 1 |
| IQ-021 | GRANTs por coluna em `churches`, `church_memberships`, `profiles` | 2 |
| IQ-026 | Exportação LGPD: checar erro de cada consulta e falhar com 500 claro | — |
| IQ-036 | Consentimento explícito de contato do visitante (checkbox registrado) | — |
| IQ-009 / IQ-044 / IQ-046 | Testes do webhook e do `syncChargeFromProvider`; E2E de cron/webhook com segredo definido (exigir 401); teste de bundle falhar quando `.next` não existir | 7 |

## P2 — erros funcionais, arquitetura e confiabilidade

| Item | O que fazer |
|---|---|
| IQ-006 | Editar, remarcar, cancelar e concluir eventos (com notificação e efeito nas escalas) |
| IQ-018 | Validar endpoint de push (allowlist de provedores: FCM, Mozilla, Apple, Windows) e vincular a inscrição ao dono |
| IQ-020 | Webhook: janela de tempo para `ts` e exigir `data.id` assinado |
| IQ-022 | Alinhar o histórico de migrations de produção com os arquivos (ou passar a aplicar exatamente os arquivos) e tornar as migrations idempotentes |
| IQ-023 | Ordenar as próximas escalas no banco (RPC ou view) |
| IQ-025 | Timeout e `Idempotency-Key` no envio de e-mail |
| IQ-027 / IQ-029 / IQ-043 | Logar falhas de compensação; conferir linhas afetadas; transações via RPC; mostrar erros de `Result` |
| IQ-030 a IQ-034, IQ-037 | Notificar cancelamento de escala; aplicar rodízio na escala manual e tela de política; expiração de cobranças Pix; definir o que é "Ensaio"; escopo por ministério; restrição única só para escalas ativas |
| IQ-039 / IQ-041 | `useId()` nos campos; confirmação para ações sensíveis |
| IQ-045 | Testes de Server Actions (autorização e validação) |

## P3 — performance e qualidade de código

IQ-024 (cache de funções nas policies com `(select ...)`, índices de listagem e de FK), IQ-028 (gerar tipos `Database` do Supabase e remover casts), IQ-035 (definir capacidades do papel `leader`), IQ-038 (`loading.tsx`), IQ-040 (contraste das bordas), IQ-042 (validar e corrigir o menu ao girar), IQ-047 (uma validação de Auth por requisição), PERF-004 (zod fora do bundle comum).

## P4 — limpeza

Itens LOW/INFO do anexo A do registro 12 e o inventário 10:
- remover os 7 itens de código morto de confiança alta (incluindo `acceptInvitationAction` e `@electric-sql/pglite`);
- documentar `tools/e2e-stack/compose-shots.ts`;
- corrigir comentários e documentação divergentes (`next.config.ts`, `docs/API_CONTRACTS.md`);
- atualizações de correção de dependências.

## Critério para considerar a remediação concluída
- Cada item P0/P1 com teste que falhava antes e passa depois (inclusive o ataque reproduzido).
- CI verde na `main` com os mesmos comandos deste relatório.
- Nova rodada curta de red team sobre os itens corrigidos.
