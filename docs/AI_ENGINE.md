# IGREJAQUA — Motor de IA (domínio separado)

Status: **escala, repertório automático e assistentes (comunicado/devocional, explicação bíblica, sugestões pastorais) implementados.** Provedor: DeepSeek direto (`DEEPSEEK_API_KEY` + `DEEPSEEK_MODEL`) ou **Vercel AI Gateway** (padrão em produção, autenticado pelo token OIDC do deploy; modelo `AI_GATEWAY_MODEL`, padrão `deepseek/deepseek-v4-flash`). `AI_DISABLED=1` desliga tudo.

## 1. Princípios
1. A IA é **consultiva**. Nunca decide segurança, elegibilidade ou publicação.
2. Fluxo obrigatório: `COLETA → GERAÇÃO → VALIDAÇÃO DETERMINÍSTICA → REVISÃO HUMANA → RASCUNHO → PUBLICAÇÃO`. Não existe publicação automática.
3. Chave DeepSeek **somente** no servidor; chamadas só a partir de `src/lib/ai` invocado por Route Handler/Server Action autorizados.
4. Dados pessoais minimizados e pseudonimizados antes de sair do servidor.

## 2. Estrutura
```
src/lib/ai/
  client.ts            # DeepSeek (server-only), timeout, retry com backoff, circuit breaker
  prompts/             # templates versionados (prompt_version)
  collectors/          # montam o contexto mínimo a partir do banco (com RLS do usuário)
  pseudonymize.ts      # mapa efêmero memberId→"M01" (em memória, por execução)
  schemas/             # Zod de entrada e saída por ai_run_kind
  validators/          # camada determinística (§4)
  orchestrator.ts      # executa o pipeline e grava ai_generation_runs
```
Rota: `POST /api/ai/schedule`, `/repertoire`, `/vocal-key`, `/rehearsal-plan`, `/transitions` (ver API_CONTRACTS).

## 3. Capacidades
| Capacidade | Entrada mínima | Saída (Zod) |
|---|---|---|
| Escala inteligente | sessão, funções exigidas, candidatos (token, funções, disponível s/n, contagem recente por função) | `[{function, candidate: "M07", rationale}]` |
| Rotação justa | histórico agregado (contagens), políticas | ajustes sugeridos sobre a escala |
| Sugestão de repertório | tema/escritura, duração alvo, músicas elegíveis (id, título, tom, bpm, tags, última vez usada) | `[{songVersionId, position, reason}]` |
| Tom vocal | faixa do vocalista (notas), extensão da melodia, tom original | **calculado em código** (R-18); a IA apenas explica |
| Plano de ensaio | duração, músicas, nível de dificuldade | blocos de tempo + foco |
| Transições | par de músicas (tons, bpm) | texto sugerido; distância tonal vem do código |

> Onde existe resposta determinística (tom vocal, distância tonal), **o código decide e a IA só redige a justificativa**.

## 4. Camada de validação determinística
Executa após o parse Zod, sobre o banco (com o JWT do usuário solicitante):

| Verificação | Regra |
|---|---|
| Existência do membro | token resolve para `membership` real |
| Vínculo com a igreja | `church_id` da sessão = da membership, status ativo (R-03) |
| Elegibilidade no ministério | `ministry_memberships` ativo e função compatível (R-09) |
| Disponibilidade | sem `unavailabilities` conflitante (R-10) |
| Duplicidade | sem lineup repetido/sobreposto (R-07, R-08) |
| Rotação | limites R-13/R-14 |
| Existência de música | `song_version_id` pertence à igreja, `status=published` |
| Consistência do evento | sessão existe, não cancelada, não passada |
| Tamanho/forma | arrays ≤ limites; sem campos extras (`.strict()`) |

Resultado: `validation_report` com `ok`, `violations[]` (código da regra, severidade). Itens inválidos **são removidos ou marcados**, nunca "consertados" pelo LLM. Se `violations` bloqueantes > 0, `status=validation_failed` e nada vira rascunho. Uma segunda tentativa automática (1x) pode reenviar apenas as violações.

## 5. Estados de `ai_generation_runs`
`pending → generated → (validation_failed | validated) → (accepted | discarded)`; `error` em falha de rede/formato. `accepted` cria `event_lineup` em **draft** com `source='ai'` e `ai_run_id`. Publicar continua exigindo `publish_schedule`.

## 6. Minimização de dados enviados à DeepSeek
**Nunca enviar:** nome, e-mail, telefone, endereço, foto, CPF, motivo de indisponibilidade, texto de oração, `church_id`/`user_id` reais.
**Enviar:** tokens efêmeros (`M01…`), funções, booleano de disponibilidade, contagens agregadas, ids de música *substituídos por índices* (mapeados de volta no servidor), tons, bpm, títulos de música (conteúdo público) — títulos podem ser trocados por índice se a igreja optar.
Controles: `church_settings.ai_enabled` (padrão **false**), consentimento registrado em `consent_records`, `input_digest` (hash) em vez de payload gravado, `raw_output` sem identificadores, limite de tokens, sem treinamento sobre dados (verificar e registrar os termos vigentes da API — PENDING_REVIEW).

## 7. Riscos específicos
| Risco | Mitigação |
|---|---|
| **Transferência internacional (LGPD art. 33)**: provedor fora do Brasil | pseudonimização forte + consentimento + parecer jurídico antes do Gate 5; alternativa: provedor com região no Brasil / modelo hospedado |
| Alucinação de membro/música | validação determinística; ids nunca confiados |
| Prompt injection via títulos/notas | conteúdo do usuário sempre em campo de dados delimitado; saída só aceita via schema; nenhuma ferramenta/ação executada pelo LLM |
| Custo/abuso | rate limit por usuário/igreja, teto de tokens, orçamento mensal por igreja |
| Indisponibilidade da API | timeout, circuit breaker, o produto funciona 100% sem IA (escala manual) |
| Viés de rotação | métricas de justiça calculadas em código e exibidas na revisão |

## 8. API DeepSeek
Usar a API oficial (documentação em api-docs.deepseek.com), compatível com SDK estilo OpenAI. **Nomes de modelo, URL-base, limites e preços não foram verificados neste Gate** (PENDING_REVIEW); ficam em `config/ai.ts` + variáveis de ambiente e são confirmados no Gate 5 com chamada real de homologação.

## 9. Implementado (escala)
- `src/lib/ai`: `config`, `client` (timeout 30 s, retry 2x com backoff, disjuntor), `prompts/schedule` (`schedule-v1`), `collectors/schedule` (RLS do usuário), `schedule-context` (candidatos, rotação, pseudonimização, resolução da saída), `validators/schedule`, `orchestrator`.
- Rotas: `POST /api/ai/schedule` (gera e valida) e `POST /api/ai/runs/{id}` (`accept` cria `event_lineup` em **draft**, `source='ai'`; `discard`). Rate limit: 10/h por usuário e 60/dia por igreja.
- Banco (sem service role): `ai_begin_schedule_run`, `ai_finish_run`, `ai_accept_schedule_run`, `ai_discard_run`, `set_church_ai` (consentimento em `consent_records`; `ai_enabled` só muda por essa função).
- Rótulos livres (instrumentos/funções) passam por `sanitizeLabel` antes de entrar no prompt (injeção).
- **Repertório automático (2026-11-27, decisão do responsável):** job diário `GET|POST /api/cron/repertoire` (`Authorization: Bearer $CRON_SECRET`) procura cultos/ensaios dos próximos 5 dias sem setlist (igreja com IA ligada e consentida) e gera um **rascunho** por sessão: setlist de 3–7 músicas escolhidas **só entre as já cadastradas** (tokens S01…, nunca ids) + até 5 **músicas novas para conhecer** (só título/artista; o prompt proíbe letra e cifra e o validador recusa colchetes, links e títulos já cadastrados). Contexto sem pessoas (`ai_repertoire_context`): sessão, tema do devocional mais recente, título/tom/bpm/tags/dias desde o último uso. Validação determinística em `validators/repertoire` (música inexistente/repetida e tamanho bloqueiam; uso recente < 14 dias só avisa). O setlist só nasce com aceite humano (`ai_accept_repertoire_run`, permissão `manage_repertoire`/`manage_schedule`, setlist vazio, músicas ainda publicadas); `ai_discard_repertoire_run` descarta. Service role restrita a `modules/repertoire/ai-store.ts`. Prompt `repertoire-v1`. Erro do provedor grava `status='error'` e a sessão é tentada de novo após 20 h; rascunho descartado não é refeito.
- Não implementado: reenvio automático de violações (§4), rotação justa como capacidade própria, tom vocal, plano de ensaio, transições, orçamento mensal por igreja.
- Não exercitado contra serviços reais: nenhuma chamada real à DeepSeek e nenhuma sessão Supabase real.

## Classificação
Arquitetura: PENDING_REVIEW · Implementação: parcial (escala; repertório automático) · Parecer LGPD de transferência: BLOCKED (para ativar IA em produção; a tela de ativação exibe o aviso e registra o consentimento).

## 10. Assistentes (2026-11-29)
Todos seguem `runAssist` (`src/lib/ai/assist.ts`): limite de 20/h por pessoa → `ai_begin_assist_run` (membro ativo, IA ligada e consentida, permissão por tipo, teto de 300 execuções/dia por igreja) → geração → validação Zod estrita → `ai_finish_run` (só hash da entrada, modelo e tokens; **nenhum texto gravado**). O resultado sempre volta como rascunho para revisão humana.

| Assistente | Quem usa | O que sai do servidor | Validação determinística |
|---|---|---|---|
| Rascunho de comunicado/devocional (`content-draft-v1`) | administração e `manage_content` | anotações da liderança com e-mail, telefone e CPF removidos | HTML/controle removidos; referência bíblica só se `parseReference` reconhecer; preenche o formulário, nunca publica |
| Explicar passagem (`bible-explain-v1`) | qualquer membro | texto bíblico buscado no servidor (público), até 60 versículos | formato estrito (2–5 ensinos); aviso "confira com a Bíblia e a liderança" |
| Cifra com IA (`chord-draft-v1`) | administração e `manage_repertoire` | título, intérprete, tom e a letra que a própria igreja colou (opcional) | **a IA nunca é fonte de letra**: com letra colada, a letra da saída é conferida palavra por palavra; sem letra, só acordes/rótulos curtos/repetições são aceitos; acordes validados por notação; rascunho com prévia, salvo só por ação humana |
| Sugestões pastorais (`pastoral-insights-v1`) | administração | apenas números agregados do engajamento (30 dias) | frases que citem número ausente dos dados são descartadas |

**Oração nunca vai à IA** (§6): o texto dos pedidos é sensível; o painel mostra só contagens.

## 11. Provedor via Vercel AI Gateway
`parseAiConfig` escolhe: DeepSeek direto → `AI_GATEWAY_API_KEY` → token OIDC (`VERCEL=1`, lido a cada chamada com `@vercel/oidc`). Endpoint compatível com OpenAI (`https://ai-gateway.vercel.sh/v1/chat/completions`), então o cliente, o disjuntor e os retries são os mesmos. Custo e uso aparecem em Vercel → AI Gateway → Logs.
