# 12 — Registro consolidado de achados

Auditoria somente-leitura do IGREJAQUA no commit `339969f` (branch `audit/full-system-assessment`), 2026-11-30.
Fontes: relatórios 02 a 11, de 8 agentes especializados mais o orquestrador (dependências).

## Como este registro foi montado (verificação cruzada)

1. Os 8 agentes produziram **172 achados brutos** (anexo A).
2. Achados que descrevem o mesmo defeito foram **agrupados** num item consolidado `IQ-xxx`, com todas as fontes listadas.
3. O orquestrador **reproduziu de forma independente** os achados de severidade alta antes de aceitá-los:
   - **IQ-001:** leitura do GRANT e da policy `mm_update`.
   - **IQ-003:** leitura de `parseBrlToCents`.
   - **IQ-004:** regex medida isoladamente: 50 KB → 205 ms, 100 KB → 630 ms, 200 KB → 2,86 s.
   - **IQ-007:** `safeNextPath("/.//evil.com")` → `//evil.com` → `https://evil.com/`.
   - **IQ-002:** nenhuma migration usa `aal`.
   - **IQ-008:** `touchstart` pausa e o `onClick` do mesmo toque religa.
   - **IQ-011:** `exception when others then return`.
   - **IQ-012:** produção tem só 2 jobs no `pg_cron`, o `vercel.json` não tem crons e a Vercel não tem `CRON_SECRET`.
4. Severidade ajustada na consolidação: **IQ-012** (agendamentos ausentes) subiu de MEDIUM para **HIGH**. A verificação mostrou que e-mail e push nunca são entregues em produção.
5. Nenhum achado CRITICAL foi confirmado. Não houve vazamento entre igrejas, acesso anônimo nem exposição de segredos.

Status: **COMPROVADO** = reproduzido ou verificado no código/banco; **HIPÓTESE** = precisa de validação.

## Resumo

| Severidade | Consolidados | Brutos (antes de agrupar) |
|---|---|---|
| CRITICAL | 0 | 0 |
| HIGH | 11 | 10 |
| MEDIUM | 36 | 44 |
| LOW | ver anexo (78 brutos) | 78 |
| INFO | ver anexo (40 brutos) | 40 |

Os itens LOW e INFO não foram reescritos um a um: estão no anexo A com o ID do agente, e o detalhe e a evidência estão no relatório de origem.

## Itens HIGH

| ID | Título | Fontes | Status | Prioridade |
|---|---|---|---|---|
| IQ-001 | Quem tem só `manage_members` num ministério troca `ministry_memberships.membership_id` e herda as permissões de outra pessoa (escalada de privilégio, sem registro em auditoria). Causa: GRANT UPDATE na tabela inteira + policy `mm_update` sem impedir troca de `membership_id`. Produção igual. | SEC-001, SEC-008 | COMPROVADO (reproduzido em banco local; código e produção conferidos) | P0 |
| IQ-002 | MFA obrigatório do admin cobrado só pelo Next.js. Nenhuma policy/RPC confere `aal`: com a senha, sem o 2º fator, dá para chamar o PostgREST direto (trocar chave Pix, confirmar contribuições, mudar papéis, ler o financeiro). As rotas `/api/ai/*` também não cobram MFA. | SEC-002 | COMPROVADO no banco; ataque com token real não executado | P0 |
| IQ-003 | `parseBrlToCents` apaga todo ponto: "10.50" vira R$ 1.050,00 numa cobrança Pix (teclado decimal do celular usa ponto). Há dois parsers de dinheiro com regras diferentes. | CQ-001, CQ-002 | COMPROVADO | P0 |
| IQ-004 | Negação de serviço no importador de músicas: regex com custo quadrático (`extract.ts:58-59,169`) em páginas de até 1,5 MB, e o "timeout de 8 s" é de inatividade, não total (um servidor que envia 1 byte por vez prende a função). Qualquer pessoa cria a própria igreja e dispara. | RT-001, RT-006, BE-002 | COMPROVADO (medido) | P0 |
| IQ-005 | Nenhum `error.tsx`/`global-error.tsx`: qualquer erro de servidor mostra a tela padrão do Next em inglês, sem menu nem "Tentar de novo"; se a contagem de notificações falhar, nenhuma página logada abre. | FE-001 | COMPROVADO (código) | P1 |
| IQ-006 | Evento só pode ser criado: sem editar, remarcar, cancelar, concluir ou excluir; escalas ficam presas ao horário original. | ARCH-001 | COMPROVADO (código) | P2 |
| IQ-007 | Sem CI: push direto na `main` sem typecheck/lint/testes/SQL/build automáticos; `npm run check` não inclui build, SQL nem E2E; Node local 22 × produção 26. | ARCH-002, DEP-005, QA-007, DEP-003 | COMPROVADO | P1 |
| IQ-008 | Modo Palco: "Pausar" não pausa em tela de toque; "+/−" interrompem a rolagem. | FE-002 | COMPROVADO (código) | P1 |
| IQ-009 | Webhook do Mercado Pago e `syncChargeFromProvider` sem nenhum teste (divergência de valor, conta desconectada, idempotência, 500 para retry). | QA-002 | COMPROVADO | P1 |
| IQ-010 | `tests.denied` aceita qualquer erro como "negado" (até tabela inexistente): 177 negações de RLS podem passar pelo motivo errado. | QA-001 | COMPROVADO | P1 |
| IQ-012 | Agendamentos ausentes em produção: `/api/cron/deliver` (e-mail/push) e `/api/cron/repertoire` não têm agendador (sem crons no `vercel.json`, só 2 jobs no `pg_cron`, sem `CRON_SECRET` na Vercel). E-mail e push nunca saem; o job de repertório por IA nunca roda. | ARCH-009, BE-005, PERF-003, BE-011 | COMPROVADO (produção conferida) | P1 |

(IQ-011 abaixo está entre os MEDIUM de segurança; a numeração segue a ordem de consolidação.)

## Itens MEDIUM

### Segurança e integridade
| ID | Título | Fontes | Status | Prioridade |
|---|---|---|---|---|
| IQ-011 | Redirecionamento aberto: `safeNextPath("/.//evil.com")` → `//evil.com` (login e `/callback`). | RT-002 | COMPROVADO | P0 |
| IQ-013 | `ai_finish_run` aceita do cliente `status='validated'`, relatório e tokens inventados: a trilha da validação determinística deixa de ser confiável. | SEC-003, DB-015, RT-005 | COMPROVADO | P1 |
| IQ-014 | Qualquer membro esgota a cota diária de IA da igreja (300 chamadas a `ai_begin_assist_run` em 59 ms); a quota é consumida antes da checagem de permissão. | RT-004, BE-010 | COMPROVADO | P1 |
| IQ-015 | Limites de taxa só existem no app: pelo PostgREST um membro criou 50 igrejas, 200 pedidos de oração e 1000 cobranças Pix pendentes. | RT-003, SEC-006 | COMPROVADO | P1 |
| IQ-016 | Limites de login/MFA por (IP, e-mail) e o Supabase Auth só vê o IP da Vercel; TOTP sem limite na aplicação. | SEC-004, RT-010, BE-014 | HIPÓTESE | P1 |
| IQ-017 | `create_song` chamada direto aceita `p_origin='public_domain'`: pula a declaração de direitos e marca como redistribuível. | BE-001 | COMPROVADO (SQL/grants) | P1 |
| IQ-018 | Inscrição de push aceita qualquer URL https (inclusive IP interno) e o cron faz POST para ela (SSRF cego); dá para tomar a inscrição de outra pessoa conhecendo o endpoint. | BE-003, SEC-007, BE-017 | COMPROVADO (código) | P2 |
| IQ-019 | Igreja suspensa continua gravável por líderes de ministério (helpers de permissão não checam o status da igreja). | DB-001 | COMPROVADO | P1 |
| IQ-020 | Webhook do Mercado Pago não confere a idade de `ts` e, sem `data.id` na query, usa o id do corpo (não assinado). Efeito limitado: o status vem da API do provedor e valor/referência são conferidos. | QA-003, BE-008, SEC-009, RT-008 | COMPROVADO (código); impacto HIPÓTESE | P2 |
| IQ-021 | GRANT UPDATE de tabela inteira em `churches`, `church_memberships`, `profiles` libera colunas fora do formulário (ex.: admin suspende a própria igreja de forma irreversível pela aplicação; usuário altera o próprio `deleted_at`). | SEC-005 | COMPROVADO | P1 |

### Dados e backend
| ID | Título | Fontes | Status | Prioridade |
|---|---|---|---|---|
| IQ-022 | Histórico de migrations em produção diverge dos arquivos (versões e 7 textos); várias migrations não idempotentes. Schema resultante é o mesmo. | DB-003, DB-006 | COMPROVADO | P2 |
| IQ-023 | "Minhas próximas escalas" no painel ordena só a tabela embutida: lista fora de ordem e `limit(10)` arbitrário. | DB-004 | COMPROVADO | P2 |
| IQ-024 | Custo de RLS por linha (14–28× sem cache de função) e índices ausentes em listagens e no agendador de publicação. | DB-002, PERF-001 | COMPROVADO local; produção HIPÓTESE (volume pequeno) | P3 |
| IQ-025 | E-mail (Resend) sem timeout nem `Idempotency-Key`; o lease de 5 min pode reenviar. | BE-004 | COMPROVADO (código); duplicação HIPÓTESE | P2 |
| IQ-026 | Exportação LGPD ignora erro das 9 consultas e sempre responde 200 (arquivo pode vir incompleto). | CQ-005, BE-016 | COMPROVADO | P1 |
| IQ-027 | Compensações da cobrança Pix com erro descartado sem log (cobrança pendente sem rastro). | CQ-006 | COMPROVADO | P2 |
| IQ-028 | Clientes Supabase sem tipo `Database` (todo `data` é `any` implícito) e casts `as {…}` sem validação, inclusive no estorno. | CQ-003, CQ-004, ARCH-024 | COMPROVADO | P3 |
| IQ-029 | Deletes/updates retornam `ok` quando a RLS não altera nada (~10 actions) e operações multi-passo sem transação (`addLibrarySongAction`, `recordMeetingAction`, `removeFromSetlistAction`). | BE-006, BE-007 | COMPROVADO | P2 |

### Regras de negócio
| ID | Título | Fontes | Status | Prioridade |
|---|---|---|---|---|
| IQ-030 | Cancelar ou recusar escala não notifica ninguém (comentário diz o contrário). | ARCH-003 | COMPROVADO | P2 |
| IQ-031 | Política de rodízio só vale para a IA; escala manual ignora e não há tela para configurá-la. | ARCH-004 | COMPROVADO | P2 |
| IQ-032 | Cobranças Pix pendentes nunca expiram; a tesouraria não é avisada. | ARCH-005 | COMPROVADO | P2 |
| IQ-033 | "Ensaios" existem só como tipo de evento; `manage_rehearsals` é decorativa. | ARCH-006 | COMPROVADO | P2 |
| IQ-034 | Repertório e agenda não são escopados por ministério. | ARCH-007 | COMPROVADO | P2 |
| IQ-035 | Papel `leader` só dá visibilidade, nenhuma capacidade de ação. | ARCH-008 | COMPROVADO | P3 |
| IQ-036 | Visitantes: consentimento de contato presumido ao preencher telefone/e-mail; sem conversão em membro. | ARCH-010 | COMPROVADO | P1 (LGPD) |
| IQ-037 | Não dá para reescalar a mesma pessoa/função depois de cancelar (restrição única inclui canceladas). | ARCH-011 | COMPROVADO | P2 |

### Frontend e acessibilidade
| ID | Título | Fontes | Status | Prioridade |
|---|---|---|---|---|
| IQ-038 | Sem `loading.tsx`/`Suspense`: navegação sem retorno visual. | FE-003, PERF-011 | COMPROVADO | P3 |
| IQ-039 | IDs duplicados/derivados do rótulo em formulários (rótulo foca o campo errado; dica/erro não lidos). | FE-004, FE-005 | COMPROVADO | P2 |
| IQ-040 | Bordas de campos com contraste abaixo de 3:1 (WCAG 1.4.11). | FE-006 | COMPROVADO | P3 |
| IQ-041 | Ações sensíveis sem confirmação (mudar papel para Administração, remover chave Pix, desconectar Mercado Pago, novo link da igreja, remover autenticador). | FE-007 | COMPROVADO | P2 |
| IQ-042 | Menu do celular pode deixar a página inerte ao girar para paisagem com a folha aberta. | FE-008 | HIPÓTESE | P3 |
| IQ-043 | Falhas silenciosas: `Result` ignorado em algumas ações (ex.: "Entrar" no onboarding). | FE-010 | COMPROVADO | P2 |

### Testes e performance
| ID | Título | Fontes | Status | Prioridade |
|---|---|---|---|---|
| IQ-044 | E2E de webhook e cron aceitam `401 OU 503`: a autenticação nunca é testada. | QA-004 | COMPROVADO | P1 |
| IQ-045 | Nenhuma das Server Actions tem teste direto de autorização/validação; `tests/integration` referenciada e inexistente. | QA-005, QA-011 | COMPROVADO | P2 |
| IQ-046 | Teste de segredos no bundle pula em silêncio sem `.next`. | QA-006 | COMPROVADO | P1 |
| IQ-047 | 2 a 4 chamadas ao servidor Auth por navegação, em série. | PERF-002 | COMPROVADO | P3 |

## Itens em que os agentes divergiram (resolução)

| Tema | Divergência | Resolução |
|---|---|---|
| Agendamentos | ARCH-009 e BE-005 classificaram como MEDIUM (config externa); PERF-003 notou que não há agendamento em produção | Verificado em produção: não existe agendador → **HIGH** (IQ-012) |
| CI | ARCH-002 HIGH; DEP-005 e QA-007 MEDIUM | Mantido **HIGH** (IQ-007): push direto na `main` sem barreira |
| `ai_finish_run` | SEC-003 MEDIUM, DB-015 LOW, RT-005 MEDIUM | **MEDIUM** (IQ-013): o impacto é integridade da trilha, não acesso |
| Webhook | QA-003 MEDIUM, BE-008/SEC-009/RT-008 LOW | **MEDIUM** com impacto HIPÓTESE (IQ-020) |
| Timeout do importador | BE-002 MEDIUM, RT-006 separado | Unificado ao ReDoS em **HIGH** (IQ-004): ambos prendem a função |

## Falsos positivos e itens rebaixados
- Nenhum agente encontrou acesso entre igrejas; o red team e o auditor de segurança tentaram e falharam (ver "Verificado e OK" em 02 e 09). Não há achado de isolamento.
- `anon` sem acesso a tabelas e RPCs: confirmado por 3 agentes, inclusive em produção.
- SSRF do importador: 2 agentes testaram IP decimal/octal/hexa, IPv6 mapeado, metadados da nuvem e DNS para 127.0.0.1 → bloqueados. Não é achado.
- Código morto: o inventário 10 confirmou 5 candidatos como vivos (rotas e registries); só 7 itens têm confiança alta.

## Anexo A — Todos os 172 achados brutos dos agentes

Lista gerada a partir dos relatórios 02–11 (título, severidade e status como cada agente registrou). Para saber em que item consolidado cada achado entrou, veja a coluna "Fontes" das tabelas acima.

| ID do agente | Severidade | Status | Relatório | Título |
|---|---|---|---|---|
| ARCH-001 | HIGH | COMPROVADO | 07_BUSINESS_LOGIC | Ciclo de vida de evento incompleto (sem editar, cancelar, concluir ou excluir) |
| ARCH-002 | HIGH | COMPROVADO | 07_BUSINESS_LOGIC | Ausência de pipeline de CI: push direto na `main` sem gate automatizado |
| CQ-001 | HIGH | COMPROVADO | 04_CODE_QUALITY | `parseBrlToCents` interpreta ponto decimal como separador de milhar (valor 100× maior) |
| FE-001 | HIGH | COMPROVADO | 05_FRONTEND | Nenhuma fronteira de erro (`error.tsx`/`global-error.tsx`) em todo o app |
| FE-002 | HIGH | COMPROVADO | 05_FRONTEND | Modo Palco: o botão "Pausar" não pausa em telas de toque (e "+/−" interrompem a rolagem) |
| QA-001 | HIGH | COMPROVADO | 08_QA | `tests.denied` aceita qualquer erro e pode passar pelo motivo errado |
| QA-002 | HIGH | COMPROVADO | 08_QA | handler do webhook e `syncChargeFromProvider` sem nenhum teste |
| RT-001 | HIGH | COMPROVADO | 09_PERFORMANCE | Negação de serviço por regex com custo quadrático no importador (ReDoS) |
| SEC-001 | HIGH | ver relatório | 02_SECURITY | Troca de `membership_id` em `ministry_memberships` transfere permissões (bypass da anti-escalada) |
| SEC-002 | HIGH | COMPROVADO | 02_SECURITY | MFA obrigatório do admin aplicado só na camada Next.js |
| ARCH-003 | MEDIUM | COMPROVADO | 07_BUSINESS_LOGIC | Cancelamento ou recusa de escala não notifica ninguém (o comentário afirma o contrário) |
| ARCH-004 | MEDIUM | COMPROVADO | 07_BUSINESS_LOGIC | Política de rodízio aplicada só pela IA; escala manual a ignora e não há tela para configurá-la |
| ARCH-005 | MEDIUM | COMPROVADO | 07_BUSINESS_LOGIC | Cobranças Pix pendentes nunca expiram |
| ARCH-006 | MEDIUM | COMPROVADO | 07_BUSINESS_LOGIC | "Ensaios" não existem como funcionalidade; a permissão `manage_rehearsals` é decorativa |
| ARCH-007 | MEDIUM | COMPROVADO | 07_BUSINESS_LOGIC | Repertório e agenda não são escopados por ministério (qualquer ministério controla tudo) |
| ARCH-008 | MEDIUM | COMPROVADO | 07_BUSINESS_LOGIC | Papel `leader` da igreja só concede visibilidade, nenhuma capacidade (SSOT dividida) |
| ARCH-009 | MEDIUM | COMPROVADO | 07_BUSINESS_LOGIC | Agendamentos críticos dependem de configuração externa não versionada |
| ARCH-010 | MEDIUM | COMPROVADO | 07_BUSINESS_LOGIC | Visitantes: consentimento de contato inferido, sem conversão para membro |
| ARCH-011 | MEDIUM | COMPROVADO | 07_BUSINESS_LOGIC | Reescalar a mesma pessoa e função após cancelamento quebra por restrição única |
| BE-001 | MEDIUM | COMPROVADO | 06_BACKEND | Declaração de direitos e `public_domain` contornáveis chamando o RPC `create_song` direto |
| BE-002 | MEDIUM | COMPROVADO | 06_BACKEND | O timeout do importador de músicas é de inatividade, não total: um servidor lento prende a função |
| BE-003 | MEDIUM | COMPROVADO | 06_BACKEND | SSRF cego: o endpoint de push é qualquer URL https e o cron faz POST para ela |
| BE-004 | MEDIUM | COMPROVADO | 06_BACKEND | O e-mail (Resend) não tem timeout nem chave de idempotência; o lease de 5 min pode reenviar |
| CQ-002 | MEDIUM | COMPROVADO | 04_CODE_QUALITY | Dois parsers de dinheiro com regras divergentes |
| CQ-003 | MEDIUM | COMPROVADO | 04_CODE_QUALITY | Clientes Supabase sem o genérico `Database`: todo `data` do banco é `any` implícito |
| CQ-004 | MEDIUM | COMPROVADO | 04_CODE_QUALITY | Casts `as {…}` sobre linhas do banco sem validação em runtime |
| CQ-005 | MEDIUM | COMPROVADO | 04_CODE_QUALITY | Exportação de dados do titular (LGPD) ignora erros de todas as consultas |
| CQ-006 | MEDIUM | COMPROVADO | 04_CODE_QUALITY | Compensações de cobrança Pix com erro descartado sem log |
| DB-001 | MEDIUM | COMPROVADO | 03_DATABASE | Permissões de ministério ignoram o status da igreja (igreja suspensa continua gravável) |
| DB-002 | MEDIUM | COMPROVADO | 03_DATABASE | Custo de RLS por linha e falta de índices em listagens e no agendador |
| DB-003 | MEDIUM | COMPROVADO | 03_DATABASE | Versões das migrations em produção diferentes dos arquivos; 7 textos divergentes |
| DB-004 | MEDIUM | COMPROVADO | 03_DATABASE | "Minhas próximas escalas" ordena a tabela embutida, não as escalas; `limit(10)` vira arbitrário |
| DEP-005 | MEDIUM | COMPROVADO | 11_DEPENDENCY | Sem pipeline de CI no repositório (MEDIUM) |
| FE-003 | MEDIUM | COMPROVADO | 05_FRONTEND | Nenhum `loading.tsx`/`Suspense`: navegações sem retorno visual |
| FE-004 | MEDIUM | COMPROVADO | 05_FRONTEND | IDs duplicados em formulários repetidos (rótulo associado ao campo errado) |
| FE-005 | MEDIUM | COMPROVADO | 05_FRONTEND | IDs derivados do rótulo contêm espaços: `aria-describedby` de dica e erro quebra |
| FE-006 | MEDIUM | COMPROVADO | 05_FRONTEND | Contraste não textual insuficiente nas bordas de campos (WCAG 1.4.11) |
| FE-007 | MEDIUM | COMPROVADO | 05_FRONTEND | Ações sensíveis ou destrutivas sem confirmação |
| FE-008 | MEDIUM | HIPÓTESE | 05_FRONTEND | Folha "Menu" modal com `md:hidden` pode deixar a página inerte ao girar o aparelho |
| FE-010 | MEDIUM | COMPROVADO | 05_FRONTEND | Falhas silenciosas: ações cujo `Result` é ignorado |
| PERF-001 | MEDIUM | COMPROVADO | 09_PERFORMANCE | Políticas RLS chamam funções SECURITY DEFINER por linha (14× mais lento) |
| PERF-002 | MEDIUM | COMPROVADO | 09_PERFORMANCE | 2 a 4 chamadas ao servidor Auth por navegação |
| PERF-003 | MEDIUM | COMPROVADO | 09_PERFORMANCE | Job de repertório por IA: no máximo 10 sessões por dia em toda a plataforma, em série, perto do `maxDuration` |
| QA-003 | MEDIUM | COMPROVADO | 08_QA | webhook pega `data.id` do corpo sem assinatura e não verifica a idade de `ts` |
| QA-004 | MEDIUM | COMPROVADO | 08_QA | E2E de webhook e cron aceitam `401 OU 503`, e o ramo 401 nunca é exercitado |
| QA-005 | MEDIUM | COMPROVADO | 08_QA | Server Actions sem teste direto de autorização e validação |
| QA-006 | MEDIUM | COMPROVADO | 08_QA | teste de bundle depende de `.next` e é pulado em silêncio |
| QA-007 | MEDIUM | COMPROVADO | 08_QA | não há CI nem cobertura mensurável |
| RT-002 | MEDIUM | COMPROVADO | 09_PERFORMANCE | Redirecionamento aberto: `safeNextPath` aceita segmentos de ponto que viram `//host` |
| RT-003 | MEDIUM | COMPROVADO | 09_PERFORMANCE | Os limites de taxa do app são contornados chamando o PostgREST diretamente |
| RT-004 | MEDIUM | COMPROVADO | 09_PERFORMANCE | Qualquer membro esgota a cota diária de IA da igreja inteira |
| RT-005 | MEDIUM | COMPROVADO | 09_PERFORMANCE | `ai_finish_run` permite ao solicitante gravar o próprio resultado “validado” |
| SEC-003 | MEDIUM | COMPROVADO | 02_SECURITY | `ai_finish_run` aceita relatório "validated" forjado pelo cliente |
| SEC-004 | MEDIUM | HIPÓTESE | 02_SECURITY | Limites de tentativa de login/MFA insuficientes e IP do servidor compartilhado |
| ARCH-012 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Tabela legada `contributions` sem nenhum uso (duplica `church_pix_keys`/`pix_charges`) |
| ARCH-013 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Setlist desconectado da escala e Palco sem navegação de culto |
| ARCH-014 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Repertório sem edição de metadados, exclusão ou múltiplas versões |
| ARCH-015 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Duplicidade de músicas sem barreira no banco e com duas normalizações |
| ARCH-016 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Remoção de item do setlist não é atômica (o comentário diz que é) |
| ARCH-017 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Escala: status `replaced` sem fluxo, resposta sem janela temporal e notificação deduplicada para sempre |
| ARCH-018 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Auditoria gravada mas sem tela; capacidades declaradas e nunca usadas |
| ARCH-019 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Queries de comunicados executam escrita (publicação agendada na leitura) |
| ARCH-020 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Inversão de camadas: `lib/ai` importa tipo de `modules/ai-assist` |
| ARCH-021 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Join request e convite: fim de fluxo sem aviso |
| ARCH-022 | LOW | COMPROVADO | 07_BUSINESS_LOGIC | Documentação divergente do código |
| ARCH-023 | LOW | HIPÓTESE | 07_BUSINESS_LOGIC | Webhook do MP pode chegar antes do vínculo do pagamento e é descartado sem retry |
| BE-005 | LOW | COMPROVADO | 06_BACKEND | O cron de entrega não fixa `maxDuration` e não tem nenhum agendador declarado no repositório |
| BE-006 | LOW | COMPROVADO | 06_BACKEND | Deletes e updates retornam `ok` mesmo quando a RLS filtra e 0 linhas são afetadas |
| BE-007 | LOW | COMPROVADO | 06_BACKEND | Operações em vários passos sem transação (compensação manual que pode falhar em silêncio) |
| BE-008 | LOW | COMPROVADO | 06_BACKEND | Webhook do Mercado Pago sem janela de tempo (`ts`) e sem registro de replay |
| BE-009 | LOW | HIPÓTESE | 06_BACKEND | Pix criado no Mercado Pago pode ficar órfão quando `attachProviderPayment` falha |
| BE-010 | LOW | COMPROVADO | 06_BACKEND | A quota diária de IA da igreja é consumida antes da checagem de permissão no banco |
| BE-011 | LOW | HIPÓTESE | 06_BACKEND | O job de repertório não tem trava contra execuções concorrentes e pode estourar `maxDuration` |
| BE-012 | LOW | COMPROVADO | 06_BACKEND | Cobranças podem ser criadas direto via PostgREST, sem o rate limit da action |
| BE-013 | LOW | COMPROVADO | 06_BACKEND | Webhook responde 200 em `mismatch` e `not_connected` sem log |
| BE-014 | LOW | HIPÓTESE | 06_BACKEND | A verificação de TOTP não tem rate limit da aplicação |
| CQ-007 | LOW | COMPROVADO | 04_CODE_QUALITY | Resposta de API no cliente convertida com `as Suggestion` sem validação |
| CQ-008 | LOW | COMPROVADO | 04_CODE_QUALITY | Server Action `acceptInvitationAction` nunca usado (substituído por `joinWithCodeAction`) |
| CQ-009 | LOW | COMPROVADO | 04_CODE_QUALITY | Função `authorized()` duplicada nas rotas de cron |
| CQ-010 | LOW | COMPROVADO | 04_CODE_QUALITY | Parsing de JSON da IA repetido em três schemas |
| CQ-011 | LOW | COMPROVADO | 04_CODE_QUALITY | devDependency `@electric-sql/pglite` declarada e não usada |
| CQ-012 | LOW | COMPROVADO | 04_CODE_QUALITY | Regra `no-non-null-assertion` desligada globalmente |
| CQ-013 | LOW | COMPROVADO | 04_CODE_QUALITY | Server Actions lançam exceção (zod `.parse`) em vez de devolver `Result` |
| CQ-014 | LOW | COMPROVADO | 04_CODE_QUALITY | Componente de rota importado por outra rota (`../../(auth)/…`) |
| CQ-015 | LOW | COMPROVADO | 04_CODE_QUALITY | Tabela de preferências escrita à mão, repetindo as constantes de categoria |
| CQ-016 | LOW | COMPROVADO | 04_CODE_QUALITY | Linhas muito longas (81 linhas acima de 250 caracteres em `src/`) |
| CQ-017 | LOW | COMPROVADO | 04_CODE_QUALITY | 150 exports usados só dentro do próprio arquivo |
| DB-005 | LOW | COMPROVADO | 03_DATABASE | `churches_slug_check` diverge entre produção (case-insensitive) e migrations (case-sensitive) |
| DB-006 | LOW | COMPROVADO | 03_DATABASE | Migrations não idempotentes; uma depende de nome de constraint gerado automaticamente |
| DB-007 | LOW | COMPROVADO | 03_DATABASE | FKs para `profiles` sem `ON DELETE`: exclusão de usuário no Auth falha |
| DB-008 | LOW | COMPROVADO | 03_DATABASE | Sete funções de `private` com EXECUTE para PUBLIC |
| DB-009 | LOW | COMPROVADO | 03_DATABASE | Permissões de ministério arquivado continuam valendo |
| DB-010 | LOW | COMPROVADO | 03_DATABASE | `notification_deliveries.notification_id` com FK simples (não amarrada ao `church_id`) |
| DB-011 | LOW | COMPROVADO | 03_DATABASE | Índice redundante |
| DB-012 | LOW | COMPROVADO | 03_DATABASE | 56 FKs sem índice de cobertura (advisor de performance) |
| DB-013 | LOW | COMPROVADO | 03_DATABASE | `cron.job_run_details` cresce sem limpeza |
| DB-014 | LOW | COMPROVADO | 03_DATABASE | Tabelas sem uso no código |
| DB-015 | LOW | COMPROVADO | 03_DATABASE | `ai_finish_run` aceita status, modelo e tokens informados pelo cliente autenticado |
| DB-016 | LOW | COMPROVADO | 03_DATABASE | Proteção contra senhas vazadas desativada (Auth) |
| DEP-002 | LOW | COMPROVADO | 11_DEPENDENCY | `@electric-sql/pglite` declarado e não usado (LOW) |
| DEP-003 | LOW | COMPROVADO | 11_DEPENDENCY | Versão de Node divergente entre auditoria/testes e produção, sem `engines` (LOW) |
| FE-009 | LOW | COMPROVADO | 05_FRONTEND | Configurações embute o formulário de "Nova senha" do fluxo de autenticação (dois `<h1>` e texto fora de contexto) |
| FE-011 | LOW | COMPROVADO | 05_FRONTEND | Datas e fusos: "hoje" e "mês atual" em UTC; formatação sem `timeZone` |
| FE-012 | LOW | COMPROVADO | 05_FRONTEND | Erros de `SelectField`/`TextAreaField` e erros gerais não ligados ao campo |
| FE-013 | LOW | COMPROVADO | 05_FRONTEND | Hierarquia de cabeçalhos com saltos |
| FE-014 | LOW | COMPROVADO | 05_FRONTEND | `notFound()` dentro do app autenticado mostra a 404 da raiz, sem o shell e com "Entrar" |
| FE-015 | LOW | COMPROVADO | 05_FRONTEND | Alvos de toque abaixo de 44px (diretriz do projeto) |
| FE-016 | LOW | COMPROVADO | 05_FRONTEND | Regiões `aria-live` montadas junto com o conteúdo (anúncio não confiável) |
| FE-017 | LOW | COMPROVADO | 05_FRONTEND | "Copiar código Pix" sem tratamento de falha |
| FE-018 | LOW | COMPROVADO | 05_FRONTEND | Rascunho de IA sobrescreve o título e o texto digitados sem confirmar |
| FE-019 | LOW | COMPROVADO | 05_FRONTEND | Categoria da notificação exibida como identificador interno |
| FE-020 | LOW | COMPROVADO | 05_FRONTEND | Landmarks e nomes acessíveis repetidos |
| PERF-004 | LOW | COMPROVADO | 09_PERFORMANCE | `zod` completo (108 KB, 30 KB gzip) baixado em TODAS as páginas por causa do relatório de Web Vitals |
| PERF-005 | LOW | COMPROVADO | 09_PERFORMANCE | O diretório inteiro da igreja (`church_directory`) é baixado em várias páginas só para trocar ids por nomes |
| PERF-006 | LOW | COMPROVADO | 09_PERFORMANCE | Truncamento silencioso de listas e filtro em memória (repertório) |
| PERF-007 | LOW | COMPROVADO | 09_PERFORMANCE | Envio de e-mail sem timeout e fila processada em série |
| PERF-008 | LOW | HIPÓTESE | 09_PERFORMANCE | Timeout do cliente de IA não cobre a leitura do corpo, e o disjuntor fica só em memória |
| PERF-009 | LOW | COMPROVADO | 09_PERFORMANCE | Job `publish_due_content` a cada minuto sem índice de apoio, e histórico do pg_cron sem retenção |
| QA-008 | LOW | COMPROVADO | 08_QA | suíte E2E autenticada não pôde ser executada e seu setup é destrutivo |
| QA-009 | LOW | COMPROVADO | 08_QA | paridade de enums só lê `create type` |
| QA-010 | LOW | COMPROVADO | 08_QA | espera fixa na suíte stack |
| RT-006 | LOW | COMPROVADO | 09_PERFORMANCE | Importador: o timeout é de ociosidade, não total (envio gota a gota) |
| RT-007 | LOW | COMPROVADO | 09_PERFORMANCE | Procedência e licença da música são autodeclaradas e podem ser forjadas |
| RT-008 | LOW | COMPROVADO | 09_PERFORMANCE | Webhook do Mercado Pago: sem janela de validade para `ts` e aceita manifesto sem `data.id` |
| RT-010 | LOW | HIPÓTESE | 09_PERFORMANCE | Limite de login por (IP, e-mail) sem teto por IP; o Auth recebe o IP do servidor |
| RT-011 | LOW | HIPÓTESE | 09_PERFORMANCE | Pedido de entrada pelo link: notificação a todos os admins a cada novo pedido |
| SEC-005 | LOW | COMPROVADO | 02_SECURITY | GRANT UPDATE de tabela inteira em `churches`, `church_memberships` e `profiles` |
| SEC-006 | LOW | COMPROVADO | 02_SECURITY | Criação de `pix_charges` direto pela API, sem rate limit |
| SEC-007 | LOW | COMPROVADO | 02_SECURITY | `save_push_subscription` sobrescreve endpoint de outro usuário |
| SEC-008 | LOW | COMPROVADO | 02_SECURITY | `ministry_memberships` sem auditoria |
| SEC-009 | LOW | COMPROVADO | 02_SECURITY | Webhook do Mercado Pago sem janela de tempo |
| SEC-010 | LOW | COMPROVADO | 02_SECURITY | CSP com `style-src 'unsafe-inline'` |
| ARCH-024 | INFO | COMPROVADO | 07_BUSINESS_LOGIC | Sem tipos gerados do Supabase; resultados tratados com casts |
| ARCH-025 | INFO | HIPÓTESE | 07_BUSINESS_LOGIC | Financeiro: lançamento manual pode duplicar contribuição já automática |
| ARCH-026 | INFO | COMPROVADO | 07_BUSINESS_LOGIC | Enums de origem/fonte de música divergem entre TS e SQL (intencional, mas não documentado) |
| ARCH-027 | INFO | COMPROVADO | 07_BUSINESS_LOGIC | Rótulos de finalidade de contribuição duplicados TS × SQL |
| BE-015 | INFO | COMPROVADO | 06_BACKEND | Actions que lançam exceção em vez de devolver `Result` |
| BE-016 | INFO | COMPROVADO | 06_BACKEND | `/api/me/export` ignora erros das consultas |
| BE-017 | INFO | COMPROVADO | 06_BACKEND | `save_push_subscription` reatribui um endpoint existente a outro usuário |
| BE-018 | INFO | COMPROVADO | 06_BACKEND | O timeout da IA não cobre a leitura do corpo |
| BE-019 | INFO | HIPÓTESE | 06_BACKEND | `clientFingerprint` confia no primeiro valor de `x-forwarded-for` |
| BE-020 | INFO | COMPROVADO | 06_BACKEND | Rate limit em janela fixa |
| BE-021 | INFO | COMPROVADO | 06_BACKEND | `acceptRepertoireDraftAction` não confere se o `eventId` corresponde ao `runId` |
| CQ-018 | INFO | COMPROVADO | 04_CODE_QUALITY | `as unknown as` no `guardedLookup` (SSRF guard) |
| CQ-019 | INFO | COMPROVADO | 04_CODE_QUALITY | Comentário obsoleto em `next.config.ts` |
| CQ-020 | INFO | COMPROVADO | 04_CODE_QUALITY | Documentação de contratos cita rotas de cron inexistentes |
| CQ-021 | INFO | HIPÓTESE | 04_CODE_QUALITY | Cabeçalho `x-nonce` gravado e nunca lido |
| CQ-022 | INFO | COMPROVADO | 04_CODE_QUALITY | `catch` vazios e `eslint-disable`: todos justificados |
| DB-017 | INFO | COMPROVADO | 03_DATABASE | Advisor: 25 RPCs `SECURITY DEFINER` executáveis por `authenticated` |
| DB-018 | INFO | COMPROVADO | 03_DATABASE | Várias policies permissivas na mesma ação |
| DB-019 | INFO | COMPROVADO | 03_DATABASE | Privilégios padrão de produção concedem ALL a `anon` em objetos novos de `public` |
| DB-020 | INFO | COMPROVADO | 03_DATABASE | Leitura de comunicados faz escrita |
| DB-021 | INFO | COMPROVADO | 03_DATABASE | CHECK com `CURRENT_DATE` |
| DB-022 | INFO | COMPROVADO | 03_DATABASE | "Índices não usados" sem significado no volume atual |
| DB-023 | INFO | COMPROVADO | 03_DATABASE | Todo membro ativo vê todos os vínculos da igreja |
| DEP-001 | INFO | COMPROVADO | 11_DEPENDENCY | Nenhuma vulnerabilidade conhecida nas dependências (INFO) |
| DEP-004 | INFO | COMPROVADO | 11_DEPENDENCY | Atualizações menores e de correção disponíveis (INFO) |
| FE-021 | INFO | COMPROVADO | 05_FRONTEND | `ChordSheet`: `aria-label` em `<span>` sem papel |
| FE-022 | INFO | COMPROVADO | 05_FRONTEND | Pequenas inconsistências de estado em painéis |
| FE-023 | INFO | COMPROVADO | 05_FRONTEND | `useSearchParams` sem `Suspense` em `KeySelect` |
| FE-024 | INFO | COMPROVADO | 05_FRONTEND | Ilustração da landing usa cifras de exemplo |
| FE-025 | INFO | HIPÓTESE | 05_FRONTEND | `new URL(source.url)` durante o render do formulário de música |
| FE-026 | INFO | COMPROVADO | 05_FRONTEND | Famílias: o menu esconde uma página que a pessoa pode abrir |
| PERF-010 | INFO | COMPROVADO | 09_PERFORMANCE | Biblioteca WorshipCommons (~2 MB JSON): custo de cold start aceitável |
| PERF-011 | INFO | COMPROVADO | 09_PERFORMANCE | Todas as páginas são dinâmicas (nonce de CSP + `connection()`), inclusive as institucionais |
| QA-011 | INFO | COMPROVADO | 08_QA | pasta `tests/integration` referenciada, mas inexistente |
| RT-009 | INFO | HIPÓTESE | 09_PERFORMANCE | `/api/vitals` sem autenticação: inundação de logs |
| RT-012 | INFO | COMPROVADO | 09_PERFORMANCE | CSP com `style-src 'unsafe-inline'` |
| SEC-011 | INFO | COMPROVADO | 02_SECURITY | Funções de `private` executáveis por PUBLIC |
| SEC-012 | INFO | ver relatório | 02_SECURITY | Exceção da guarda de vínculos por GUC `iq.self_join_request` |
| SEC-013 | INFO | COMPROVADO | 02_SECURITY | Chave Pix completa legível por todo membro |
| SEC-014 | INFO | HIPÓTESE | 02_SECURITY | Aceite de convite depende do claim `email` e da confirmação de e-mail |
