# 14 — Status da remediação (2026-12-01)

Situação de cada achado do registro (`12_FINDINGS_REGISTER.md`) depois da rodada de correções.

As evidências valem para cada commit:
- `npm run check`: 397 testes passando;
- `npm run build`;
- testes SQL nos dois modos de privilégio, incluindo `supabase/tests/180_security_hardening.sql`;
- CI do GitHub verde a partir de `1fb698e`.

A migration `20261201000100_security_hardening.sql` foi aplicada em produção.

## Corrigidos

| ID | Prioridade | Correção | Onde |
|---|---|---|---|
| IQ-001 | P0 | Vínculo de ministério não troca dono, ministério ou igreja; UPDATE só nas colunas do formulário; vínculos auditados | migration 20261201000100 · teste 180 |
| IQ-002 | P0 | Papel de administração exige `aal2` também no banco (`private.session_is_aal2`) | migration · teste 180 |
| IQ-003 | P0 | `parseBrlToCents` único ("10.50" → 1050); o financeiro reutiliza essa função | `lib/payments/money.ts` |
| IQ-004 | P0 | Varredura de HTML linear, sem regex quadrática; tetos de tamanho; prazo total no fetch | `modules/repertoire/import/*` · `import-redos.test.ts` |
| IQ-005 | P1 | `error.tsx` e `global-error.tsx` | `src/app` |
| IQ-007 | P1 | CI com tipos, lint, testes, build, varredura do bundle e SQL nos dois modos | `.github/workflows/ci.yml` |
| IQ-008 | P1 | Controles do Modo Palco não interrompem a rolagem; Pausar funciona no toque | `stage-controls.tsx` |
| IQ-009 | P1 | Rota do webhook testada: assinatura, idade, 503, 500 para reenvio, só o `data.id` assinado | `tests/unit/route-auth.test.ts` |
| IQ-010 | P1 | `tests.denied` falha quando o erro vem do próprio SQL do teste | `supabase/tests/1*.sql` |
| IQ-011 | P0 | `safeNextPath` recusa caminho normalizado que começa com `//` ou `/\` | `lib/security/safe-redirect.ts` |
| IQ-012 | P1 | Crons da Vercel para `/api/cron/deliver` e `/api/cron/repertoire`; `CRON_SECRET` criado (sensível) | `vercel.json` |
| IQ-013 | P1 | Fechamento de execução de IA só pelo servidor (`ai_finish_run_server`, service_role) | migration · `lib/ai/finish-run.ts` |
| IQ-014 | P1 | Cota de IA por pessoa: 60 por dia | migration · teste 180 |
| IQ-015 | P1 | Limites no banco: cobranças Pix (20/h), igrejas (3/dia), pedidos de oração (10/h) | migration · teste 180 |
| IQ-016 | P1 | TOTP: 5 tentativas a cada 5 minutos por pessoa | `modules/security/actions.ts` |
| IQ-017 | P1 | Domínio público só com referência da Biblioteca aberta | migration · teste 170 |
| IQ-018 | P2 | Push só para serviços de push conhecidos; não toma inscrição alheia | migration · teste 100 |
| IQ-019 | P1 | Permissões de ministério não valem em igreja suspensa | migration · teste 180 |
| IQ-020 | P2 | Assinatura com `ts` fora de 1 hora é recusada; só o `data.id` assinado é usado | `mercadopago-signature.ts` · rota |
| IQ-021 | P1 | UPDATE por coluna em `churches`, `church_memberships`, `profiles` | migration · teste 180 |
| IQ-023 | P2 | "Minhas próximas escalas" ordenadas por data | `modules/events/queries.ts` |
| IQ-025 | P2 | Resend com prazo de 10 s e `Idempotency-Key` | `lib/notifications/email.ts` |
| IQ-026 | P1 | Exportação LGPD responde 503 em vez de entregar arquivo incompleto | `app/api/me/export/route.ts` |
| IQ-027 | P2 | Compensação que falha fica no log com o id da cobrança | `modules/contributions/actions.ts` |
| IQ-029 (parte) | P2 | Excluir/arquivar indisponibilidade, célula, família, membro de família, escala e chave Pix respondem erro quando nada mudou | actions dos módulos |
| IQ-030 | P2 | Cancelar escala avisa a pessoa; recusar avisa quem gerencia a escala | migration · teste 180 |
| IQ-032 | P2 | Cobranças pendentes expiram (pg_cron de hora em hora) | migration · teste 180 |
| IQ-036 (consentimento) | P1 | Data do consentimento depende da marcação explícita | `modules/visitors/actions.ts` |
| IQ-037 | P2 | Reescalar depois de cancelar (índice único parcial) | migration · teste 180 |
| IQ-038 | P3 | `loading.tsx` na área logada | `src/app/(app)/loading.tsx` |
| IQ-039 | P2 | IDs com `useId`; erro ligado ao campo por `aria-describedby` | `components/shared/*` |
| IQ-040 | P3 | Token `borda` com contraste ≥3,77:1 em todos os fundos | `globals.css` |
| IQ-041 | P2 | Confirmação antes das ações sensíveis | membros, pagamentos, MFA |
| IQ-043 | P2 | Falhas de favoritos, coleções, notificações, convites, indisponibilidade e troca de igreja aparecem na tela | componentes |
| IQ-044 | P1 | 401 e 503 testados separadamente nas rotas | `tests/unit/route-auth.test.ts` |
| IQ-046 | P1 | No CI a varredura do bundle é obrigatória (`IQ_REQUIRE_BUNDLE=1`) | `tests/security/client-bundle.test.ts` |
| Código morto | P4 | `acceptInvitationAction` (server action exposta sem uso) e `@electric-sql/pglite` removidos | — |

## Dependem do responsável (configuração externa)

| ID | O que falta |
|---|---|
| IQ-012 | E-mail e push só saem com as chaves do Resend e o par VAPID na Vercel. Sem elas, o cron roda e responde "nenhum canal configurado". Os crons rodam uma vez por dia (limite de plano gratuito). Para entrega quase imediata é preciso o plano Pro ou um agendador externo chamando a rota com `Authorization: Bearer $CRON_SECRET`. |
| IQ-016 (login) | O limite de login por IP do Supabase Auth vê o IP da Vercel. Ajustar em Authentication → Rate Limits ou ativar CAPTCHA no Supabase. |

## Decisões de produto pendentes

| ID | Decisão |
|---|---|
| IQ-006 | Editar, remarcar, cancelar e excluir eventos. É funcionalidade nova, com efeito nas escalas e nos avisos. |
| IQ-031 | Rodízio também na escala manual? Precisa de uma tela de configuração. |
| IQ-033 | Ensaios como entidade própria, ou remover a permissão `manage_rehearsals`. |
| IQ-034 | Escopo de repertório e agenda por ministério. O responsável definiu "todos leem, louvor edita", o que está coerente com o estado atual. |
| IQ-035 | Capacidades do papel `leader`. |
| IQ-036 (conversão) | Converter visitante em membro. |

## Ainda abertos (técnicos, sem urgência)

| ID | Situação |
|---|---|
| IQ-022 | O histórico de migrations em produção diverge dos arquivos. A reconciliação precisa de `supabase migration repair` com acesso ao CLI. Não altera o schema. |
| IQ-024 | Custo de RLS por linha e índices: otimização com medição antes e depois. |
| IQ-028 | Tipos `Database` gerados para os clientes Supabase. |
| IQ-029 (parte) | `addLibrarySongAction`, `recordMeetingAction` e `removeFromSetlistAction` em várias etapas sem transação; mover para RPC. |
| IQ-042 | Menu do celular ao girar com a folha aberta. |
| IQ-045 | Testes diretos de autorização das Server Actions. |
| IQ-047 | Chamadas ao Auth por navegação: cache por requisição. |
