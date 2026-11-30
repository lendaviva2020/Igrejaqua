# 04 — Auditoria de Qualidade de Código

**Agente:** AGENT 03 — Code Quality Auditor
**Data:** 2026-11-30
**Revisão auditada:** `339969f` (main) — "feat(repertório): Smart Song Finder & Chord Library"
**Modo:** somente leitura (nenhum arquivo do repositório alterado além deste relatório e do `10_DEAD_CODE_INVENTORY.md`)

---

## 1. Resumo

O código está em estado bom de higiene: `tsc --noEmit` e `eslint .` passam sem erros nem avisos, inclusive com `--noUnusedLocals --noUnusedParameters`. Não há `any` explícito, `@ts-ignore`/`@ts-expect-error`, `TODO/FIXME/XXX/HACK` nem `throw` de string. Há um único `eslint-disable`, justificado. As leituras do banco passam, na maioria, por `zod.parse` (67 ocorrências), e os erros dos Server Actions são convertidos para o tipo `Result`.

Os problemas que importam são outros:

1. **Defeito funcional comprovado em valor financeiro** (CQ-001): `parseBrlToCents` lê `"10.50"` como R$ 1.050,00, porque remove todo ponto como separador de milhar. É esse parser que valida o valor da contribuição Pix.
2. **Lógica duplicada e divergente**: existem dois parsers de dinheiro com regras diferentes (CQ-002), dois `authorized()` iguais nas rotas de cron (CQ-009) e três `try { JSON.parse }` idênticos nos schemas de IA (CQ-010).
3. **Tipagem do banco ausente** (CQ-003): os clientes Supabase não recebem o genérico `Database`, que por padrão é `any`. Por isso a métrica "0 `any`" engana: todo `data` vindo do PostgREST é `any`. Nomes de tabela e coluna, payloads de `insert/update` e parâmetros de `rpc` não são verificados em tempo de compilação. Em alguns pontos esse `any` é convertido com `as {…}` sem validação (CQ-004).
4. **Erros engolidos em fluxos sensíveis**: a exportação LGPD ignora o `error` de 9 consultas e responde 200 com listas vazias (CQ-005). A compensação de cobrança Pix usa `.catch(() => undefined)` sem nenhum log (CQ-006).
5. **Código morto pequeno**: um Server Action inteiro não é usado (`acceptInvitationAction`), além de uma constante, alguns tipos e uma devDependency. O detalhe está em `10_DEAD_CODE_INVENTORY.md`.

### Contagem por severidade

| Severidade | Qtde |
|---|---|
| CRITICAL | 0 |
| HIGH | 1 |
| MEDIUM | 5 |
| LOW | 10 |
| INFO | 6 |
| **Total** | **22** |

---

## 2. Metodologia

1. Inventário de arquivos com `find` e contagem de linhas com `cat … | wc -l`.
2. Compilador e lint reais, somente leitura:
   - `npx tsc --noEmit -p .`
   - `npx tsc --noEmit -p . --noUnusedLocals --noUnusedParameters` (verificação extra, sem alterar o tsconfig)
   - `npx eslint .`
3. **Varredura por AST** (TypeScript Compiler API de `node_modules/typescript`, script descartável no scratchpad, fora do repositório), contando com precisão: `AsExpression` (separando `as const`), `NonNullExpression` (`!`), `AnyKeyword`, `catch` vazio, `catch` sem binding e `throw` de literal string/template. Um grep simples por `as X` acusava 2.221 ocorrências, quase todas em texto em português ("as pessoas…"), e por isso foi descartado.
4. `grep -rn` para `@ts-ignore|@ts-expect-error|@ts-nocheck`, `eslint-disable`, `TODO|FIXME|XXX|HACK`, `as unknown as`, `.catch(() =>`, `console.*`, `timingSafeEqual`.
5. **Código morto**: extração de todos os `export` de `src/` por AST (989 símbolos exportados). Para cada símbolo, contagem de arquivos em `src/ tests/ tools/` que o citam com palavra inteira (`grep -rlw`), excluindo o próprio arquivo. Depois:
   - exclusão dos entrypoints por convenção do App Router (`page/layout/route/not-found/robots/sitemap/proxy`, `GET/POST`, `metadata`, `config`…);
   - busca de arquivos nunca importados (por caminho `@/…` e por nome-base, incluindo `import()`);
   - checagem manual de cada candidato: registries, re-exports, index (`@/lib/music-theory`), JSON importado e scripts/configs.
6. Dependências: para cada pacote do `package.json`, `grep` de `"<pacote>` em `src tests tools supabase` e configs (incluindo CSS e `postcss.config.mjs`).
7. Leitura manual dos pontos suspeitos e reprodução, em `node -e`, da função `parseBrlToCents` (cópia literal do corpo).

Não foram executados build, testes nem instalação de pacotes. `knip` e `ts-prune` não estão instalados e não foram instalados.

---

## 3. Métricas

| Métrica | `src/` | `tests/` + `tools/` + configs |
|---|---|---|
| Arquivos `.ts/.tsx` | 291 | 64 (`.ts`) + configs |
| Linhas | 16.269 | 4.472 |
| `any` explícito (AST `AnyKeyword`) | **0** | **0** |
| `as X` (exceto `as const`) | 81 | 61 |
| `as const` | 82 | 24 |
| `as unknown as` (duplo cast) | 1 (`safe-fetch.ts:62`) | 11 (testes de fetch mock e bench de perf) |
| Non-null `!` | 1 (`lib/ai/repertoire.ts:64`) | 41 (todos em testes) |
| `@ts-ignore` / `@ts-expect-error` / `@ts-nocheck` | 0 | 0 |
| `eslint-disable` | 1 (`mfa-settings.tsx:59`, justificado) | 0 |
| `TODO/FIXME/XXX/HACK` | 0 | 0 |
| `catch {}` vazio | 5 (todos com comentário justificando) | 0 |
| `catch` sem binding (`catch {`) | 42 | 1 |
| `throw "string"` | 0 | 0 |
| `.catch(() => undefined/null)` | 8 | — |
| `console.*` | 25 (nenhum `console.log`) | — |
| Linhas com mais de 250 caracteres | 81 | — |
| `zod .parse/.safeParse` sobre `data/row` do banco | 67 | — |
| `.parse()` que lança dentro de Server Actions | 19 | — |
| Exports sem referência externa | 166 de 989 (16 nunca usados nem no próprio arquivo) | — |

**Resultado real das ferramentas:**

```
$ npx tsc --noEmit -p .
(sem saída)  -> exit 0
$ npx tsc --noEmit -p . --noUnusedLocals --noUnusedParameters
(sem saída)  -> exit 0
$ npx eslint .
(sem saída)  -> exit 0
```

O `tsconfig` é rigoroso: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride` e `noFallthroughCasesInSwitch`. O ESLint usa `next/core-web-vitals` e `next/typescript`, com `no-explicit-any: error`, proibição de `getSession()`, AAL sem JWT e import de `@/lib/supabase/admin` fora de uma lista fechada. Uma única regra foi afrouxada: `@typescript-eslint/no-non-null-assertion: "off"` (ver CQ-012).

---

## 4. Achados

### CQ-001 — `parseBrlToCents` interpreta ponto decimal como separador de milhar (valor 100× maior)
- **Categoria:** Implementação incorreta / lógica financeira
- **Severidade:** HIGH
- **Arquivo:linha:** `src/lib/payments/money.ts:2-9`; usado em `src/modules/contributions/schemas.ts:16` (`CreateChargeSchema`), que alimenta `createPixChargeAction` e o formulário `src/app/(app)/contribuir/charge-form.tsx:37` (`inputMode="decimal"`)
- **Descrição:** a função faz `.replace(/\./g, "")` antes de tratar a vírgula. Uma entrada com ponto decimal, comum em teclados `inputMode="decimal"` com locale en-US e em quem digita no padrão americano, perde o ponto e vira inteiro.
- **Evidência:** reprodução com cópia literal do corpo da função:
  ```
  10.50    -> 105000   (R$ 1.050,00)
  50.5     -> 50500    (R$ 505,00)
  1234.56  -> 12345600 (R$ 123.456,00 — rejeitado só por passar de MAX_CENTS)
  1.250,00 -> 125000   (correto)
  ```
  Os testes (`tests/unit/pix-payments.test.ts:55-62`) cobrem só entradas com vírgula. `"1,234"` é rejeitado, mas `"10.50"` não aparece na lista de inválidos.
- **Impacto:** quem quer contribuir R$ 10,50 gera uma cobrança Pix de R$ 1.050,00 (dentro de `MAX_CENTS = 5.000.000`). O valor aparece no QR e no app do banco antes do pagamento, o que reduz o dano, mas a falha é de integridade financeira e de confiança. Existe no mesmo repositório um parser correto (`parseMoneyToCents`), o que agrava a divergência.
- **Recomendação:** unificar em um único parser (o de `modules/finance/money.ts` já trata `1234.56`) e acrescentar casos com ponto decimal aos testes. Rejeitar ambiguidade (ex.: `"1.250"`) em vez de adivinhar.
- **Status:** COMPROVADO

### CQ-002 — Dois parsers de dinheiro com regras divergentes
- **Categoria:** Lógica duplicada
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/lib/payments/money.ts:2` (`parseBrlToCents`) × `src/modules/finance/money.ts:2` (`parseMoneyToCents`)
- **Descrição:** a mesma responsabilidade (texto BRL → centavos) tem duas implementações com semânticas diferentes. A de finanças aceita `1234.56`, rejeita zero e tem limite de R$ 1 bi. A de pagamentos trata todo ponto como milhar e aceita zero. `formatCents` já é reexportado de `payments/money` por `finance/money.ts:11`, o que mostra que a unificação foi começada e não concluída.
- **Evidência:** `grep -rn "payments/money\|finance/money" src tests` mostra Contribuições e o teste `pix-payments` usando um parser, Financeiro e o teste `finance-money` usando o outro.
- **Impacto:** o mesmo valor digitado dá resultados diferentes em telas diferentes (ver CQ-001). Cada correção precisa ser feita duas vezes.
- **Recomendação:** um único `parseBrlToCents` em `lib/payments/money.ts` (ou `lib/money.ts`), com limites aplicados pelos schemas de cada módulo.
- **Status:** COMPROVADO

### CQ-003 — Clientes Supabase sem o genérico `Database`: todo `data` do banco é `any` implícito
- **Categoria:** TypeScript inseguro
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/lib/supabase/server.ts:10` (`createServerClient(...)`), `src/lib/supabase/admin.ts:11` (`createClient(...)`), `src/lib/supabase/proxy-session.ts`
- **Descrição:** `createServerClient<Database = any, …>` (em `node_modules/@supabase/ssr/dist/main/createServerClient.d.ts:8`) é chamado sem tipo do schema. Não existe arquivo de tipos gerados (`grep -rn "Database" src` não encontra nada). Assim, `from("tabela")`, as colunas em `.select/.eq/.insert` e os nomes e parâmetros de `rpc` não são verificados pelo compilador, e `data` é `any`.
- **Evidência:** `grep -rln "Database" src --include=*.ts` → vazio. As 0 ocorrências de `any` explícito convivem com centenas de valores `any` implícitos vindos de `supabase.from(...)`.
- **Impacto:** um erro de digitação em coluna ou tabela, ou uma migration que renomeie campo, só aparece em runtime ou nos testes pgTAP/E2E. O controle que impede o pior caso é o `zod.parse` nas leituras (67 pontos). As escritas (`insert/update` e parâmetros de `rpc`) não têm proteção equivalente.
- **Recomendação:** gerar `supabase gen types typescript` em `src/lib/supabase/database.types.ts`, a partir das migrations e por meio de uma nova etapa de CI, e passar `<Database>` aos três clientes. Os `as {…}` de CQ-004 deixam de ser necessários.
- **Status:** COMPROVADO

### CQ-004 — Casts `as {…}` sobre linhas do banco sem validação em runtime
- **Categoria:** TypeScript inseguro (cast em dado externo)
- **Severidade:** MEDIUM
- **Arquivo:linha:**
  - `src/modules/contributions/actions.ts:99` — `data as { provider: string; provider_payment_id: string | null } | null`
  - `src/modules/contributions/actions.ts:146` — `data as { provider; provider_payment_id; status }` (decide **estorno**)
  - `src/modules/notifications/queries.ts:33` — `data as { category; channel; enabled }[]`
  - `src/modules/cells/actions.ts:62` — `(meeting as { id: string }).id`
  - `src/app/api/me/export/route.ts:17,19` — `(m as { id: string }).id`
  - Outros casts de `data` para `unknown[]` ou `{ id: unknown }` (attendance, schedules, members, settings, content, setlists, ministries, availability) são inofensivos, porque estreitam para `unknown` e depois validam com zod.
- **Descrição:** como `data` é `any` (CQ-003), o `as` não converte nada e apenas declara uma forma presumida. O resto do código segue o padrão `zod.parse(data)`; esses pontos são exceções.
- **Evidência:** varredura AST (`AsExpression` cujo operando é `data/row/meeting/m`), linhas listadas acima.
- **Impacto:** se a coluna mudar ou vier `null`, o fluxo de estorno e reconsulta de pagamento toma decisões com campos `undefined` sem nenhum erro. Exemplo: `row.status !== "approved"` passa a ser sempre verdadeiro e o estorno falha em silêncio com "CONFLICT".
- **Recomendação:** trocar por `z.object({...}).parse(data)` como nos demais módulos, ou resolver via CQ-003.
- **Status:** COMPROVADO

### CQ-005 — Exportação de dados do titular (LGPD) ignora erros de todas as consultas
- **Categoria:** Tratamento inadequado de erros (erro engolido)
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/app/api/me/export/route.ts:10-36`
- **Descrição:** as 9 consultas (`profiles`, `church_memberships`, `data_subject_requests`, `consent_records`, `notification_preferences`, `ministry_memberships`, `event_rsvps`, `unavailabilities`, `event_lineup`) usam só `.data ?? []`. O campo `error` nunca é lido e a resposta é sempre `200` com `attachment`.
- **Evidência:** no arquivo inteiro não aparece `.error`. A linha 28 tem `profile: profile.data ?? null`.
- **Impacto:** com falha transitória, RLS ou timeout, o titular recebe um arquivo "completo" que na verdade está vazio ou parcial, sem aviso. Para portabilidade (art. 18, V) isso é uma resposta incorreta, não só uma degradação.
- **Recomendação:** se qualquer `error` vier preenchido, responder 503 `no-store` e registrar log estruturado sem PII. Também vale trocar `select("*")` por colunas explícitas.
- **Status:** COMPROVADO

### CQ-006 — Compensações de cobrança Pix com erro descartado sem log
- **Categoria:** Tratamento inadequado de erros
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/modules/contributions/actions.ts:56, 66, 83` (`markChargeCancelled(...).catch(() => undefined)`) e `:158` (`syncChargeFromProvider(...).catch(() => undefined)` depois de um estorno)
- **Descrição:** quando a geração do Pix falha, a cobrança já inserida deveria virar `cancelled`. Se esse UPDATE também falhar, o erro some, sem `console.error`.
- **Evidência:** `grep -rnE "\.catch\(\(\) =>" src` mostra 8 ocorrências; essas 4 estão no fluxo financeiro. O equivalente em `lib/notifications/deliver.ts:68` pelo menos registra o erro anterior na linha 67.
- **Impacto:** cobranças órfãs ficam `pending` sem trilha para diagnóstico e aparecem em listagens e relatórios financeiros.
- **Recomendação:** `.catch((e) => console.error("pix_charge_compensation_failed", charge.id, e instanceof Error ? e.name : "unknown"))`. Avaliar também um job de reconciliação de pendentes antigos.
- **Status:** COMPROVADO

### CQ-007 — Resposta de API no cliente convertida com `as Suggestion` sem validação
- **Categoria:** TypeScript inseguro (cast em dado externo)
- **Severidade:** LOW
- **Arquivo:linha:** `src/components/ai/ai-schedule-panel.tsx:15` (`(await res.json()) as { error?: … }`) e `:40` (`r.data as Suggestion`)
- **Descrição:** o painel confia na forma do JSON de `/api/ai/schedule`. Se o contrato mudar, a UI quebra em runtime (`result.assignments.map`).
- **Impacto:** baixo (mesma origem, mesmo deploy), mas o cast esconde quebras de contrato.
- **Recomendação:** um schema zod compartilhado entre a rota e o painel.
- **Status:** COMPROVADO

### CQ-008 — Server Action `acceptInvitationAction` nunca usado (substituído por `joinWithCodeAction`)
- **Categoria:** Código morto / código legado
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/churches/actions.ts:17` (`AcceptInvitationSchema`) e `:39-51`
- **Descrição:** `joinWithCodeAction` (linhas 67-93) já chama `rpc("accept_invitation")` como fallback. A action antiga não é importada em lugar nenhum.
- **Evidência:** `grep -rn "acceptInvitationAction" src tests tools docs` → só a definição (`churches/actions.ts:39`).
- **Impacto:** duplica a lógica de aceite de convite e mantém um rate-limit separado (`accept-invite:`). Uma correção de segurança aplicada a um caminho pode não chegar ao outro.
- **Recomendação:** remover a action e o schema (DEAD-001).
- **Status:** COMPROVADO

### CQ-009 — Função `authorized()` duplicada nas rotas de cron
- **Categoria:** Lógica duplicada
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/api/cron/deliver/route.ts:10-16` e `src/app/api/cron/repertoire/route.ts:11-17`
- **Evidência:** `grep -n "function authorized" -r src` encontra os dois corpos, idênticos (`Bearer ${secret}` + `timingSafeEqual`). A verificação `secret.length < 16` também se repete.
- **Impacto:** uma mudança na política de autenticação do agendador precisa ser feita em dois lugares.
- **Recomendação:** extrair `verifyCronRequest(request)` para `src/lib/security/cron-auth.ts`.
- **Status:** COMPROVADO

### CQ-010 — Parsing de JSON da IA repetido em três schemas
- **Categoria:** Lógica duplicada
- **Severidade:** LOW
- **Arquivo:linha:** `src/lib/ai/schemas/schedule.ts:27`, `src/lib/ai/schemas/assist.ts:39`, `src/lib/ai/schemas/repertoire.ts:21`
- **Descrição:** o mesmo bloco `try { JSON.parse } catch { return { ok:false, reason:"resposta não é JSON válido" } }` seguido de `safeParse` aparece nos três arquivos.
- **Recomendação:** um helper genérico `parseModelJson(schema, text)`.
- **Status:** COMPROVADO

### CQ-011 — devDependency `@electric-sql/pglite` declarada e não usada
- **Categoria:** Dependência desnecessária
- **Severidade:** LOW
- **Arquivo:linha:** `package.json:43`
- **Evidência:** `grep -rn "pglite\|electric-sql" --exclude-dir=node_modules .` → só `package.json` e o relatório 11 (DEP-002). Os testes SQL usam `psql` (`supabase/tests/run.sh`).
- **Impacto:** aumenta o tempo de `npm ci` e a superfície da cadeia de suprimentos sem nenhum benefício.
- **Recomendação:** remover (DEAD-007). As demais dependências foram verificadas e estão em uso: `pg` e `@types/pg` em `tools/e2e-stack` e `tests/stack/helpers.ts`; `postcss` e `@tailwindcss/postcss` em `postcss.config.mjs`; as `@fontsource*` em `app/layout.tsx`; `@vercel/oidc` em `lib/ai/config.ts`; `class-variance-authority` em `components/ui/button.tsx`.
- **Status:** COMPROVADO

### CQ-012 — Regra `no-non-null-assertion` desligada globalmente
- **Categoria:** TypeScript inseguro (configuração)
- **Severidade:** LOW
- **Arquivo:linha:** `eslint.config.mjs:12`
- **Descrição:** a regra está desligada para todo o projeto. Hoje só existe um `!` em produção (`src/lib/ai/repertoire.ts:64`, `eligible[i]!.token`, seguro porque `songs` e `eligible` têm o mesmo comprimento) e 41 em testes. Mesmo assim, nada impede regressões.
- **Recomendação:** `"error"` em `src/**` e `"off"` só em `tests/**`. Em `repertoire.ts:64`, usar `songs.map((s, i) => …)` sobre `eligible` (zip) ou um guard explícito.
- **Status:** COMPROVADO

### CQ-013 — Server Actions lançam exceção (zod `.parse`) em vez de devolver `Result`
- **Categoria:** Tratamento de erros (contrato inconsistente)
- **Severidade:** LOW
- **Arquivo:linha:** 19 ocorrências, por exemplo `src/modules/churches/actions.ts:34,91`, `src/modules/contributions/actions.ts:41`, `src/modules/events/actions.ts:27,45`, `src/modules/setlists/actions.ts:35,52`, `src/modules/repertoire/actions.ts:63`
- **Descrição:** a convenção do projeto é `Promise<Result<T>>`. Esses `.parse()` sobre o retorno do banco lançam `ZodError`, que o cliente recebe como erro genérico de Server Action, fora do `Result`. Em `contributions/actions.ts:41`, se `InsertedRow.parse` lançar, a cobrança já existe no banco e a compensação não roda.
- **Recomendação:** `safeParse` + `fail("INTERNAL", …)`, ou um wrapper `action()` que capture exceções e devolva `INTERNAL` com log.
- **Status:** COMPROVADO (padrão); impacto real HIPÓTESE (depende do banco devolver forma inesperada)

### CQ-014 — Componente de rota importado por outra rota (`../../(auth)/…`)
- **Categoria:** Abstração/organização
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/(app)/configuracoes/page.tsx:11` — `import { NewPasswordForm } from "../../(auth)/redefinir-senha/new-password-form"`
- **Impacto:** acopla dois grupos de rota. Mover ou renomear `redefinir-senha` quebra Configurações.
- **Recomendação:** mover `NewPasswordForm` para `src/components/auth/`.
- **Status:** COMPROVADO

### CQ-015 — Tabela de preferências escrita à mão, repetindo as constantes de categoria
- **Categoria:** Lógica duplicada / manutenibilidade
- **Severidade:** LOW
- **Arquivo:linha:** `src/modules/notifications/queries.ts:28-31`
- **Descrição:** os objetos `in_app/email/push` enumeram à mão as 6 categorias, que já existem em `NOTIFICATION_CATEGORIES`. Uma categoria nova exige editar esse literal; o compilador ajuda, mas o código fica com linhas de mais de 250 caracteres.
- **Recomendação:** `Object.fromEntries(NOTIFICATION_CATEGORIES.map((c) => [c, CHANNEL_DEFAULT[ch]]))`.
- **Status:** COMPROVADO

### CQ-016 — Linhas muito longas (81 linhas acima de 250 caracteres em `src/`)
- **Categoria:** Legibilidade
- **Severidade:** LOW
- **Evidência:** `awk 'length > 250' $(find src -name '*.ts' -o -name '*.tsx')` → 81. Exemplos: queries com cadeias PostgREST e JSX inteiro em uma linha só.
- **Impacto:** diffs e revisões ficam mais difíceis. Não há formatador (Prettier) configurado.
- **Recomendação:** adotar Prettier (ou `@stylistic/max-len` como aviso) em um commit isolado só de formatação.
- **Status:** COMPROVADO

### CQ-017 — 150 exports usados só dentro do próprio arquivo
- **Categoria:** Abstração desnecessária / superfície de API
- **Severidade:** LOW
- **Descrição:** a maioria são tipos de props e retorno (`LineupPanelProps`, `MemberItem`, `RsvpSummary`…), além de valores como `unavailableMessage`, `DEFAULT_GATEWAY_MODEL`, `servesInMinistry`, `lyricsOf`, `pitchClassToName`, `appUrl`, `PAGE_SIZE`, `MIN_CENTS/MAX_CENTS` e os adapters individuais de `sources/adapters.ts`, que só são acessados via `SOURCE_ADAPTERS`. Não é código morto: são usados internamente.
- **Recomendação:** retirar `export` dos valores internos quando conveniente. Para tipos de retorno de funções exportadas, manter o export é aceitável.
- **Status:** COMPROVADO

### CQ-018 — `as unknown as` no `guardedLookup` (SSRF guard)
- **Categoria:** TypeScript inseguro (justificado)
- **Severidade:** INFO
- **Arquivo:linha:** `src/modules/repertoire/import/safe-fetch.ts:62-63`
- **Descrição:** o duplo cast é necessário porque `LookupFunction` tem sobrecarga com `all: true`. O segundo cast (`addresses[0] as LookupAddress`) é seguro porque `addresses.length === 0` é tratado antes.
- **Recomendação:** comentar a razão no código. Nenhuma ação funcional.
- **Status:** COMPROVADO

### CQ-019 — Comentário obsoleto em `next.config.ts`
- **Categoria:** Código legado / documentação no código
- **Severidade:** INFO
- **Arquivo:linha:** `next.config.ts:5` — "A CSP com nonce é aplicada no middleware (src/middleware.ts)"
- **Evidência:** `ls src/middleware.ts` → não existe. A CSP fica em `src/proxy.ts:9-34` (Next 16 "Proxy").
- **Recomendação:** atualizar o comentário.
- **Status:** COMPROVADO

### CQ-020 — Documentação de contratos cita rotas de cron inexistentes
- **Categoria:** Implementação incompleta / divergência doc×código
- **Severidade:** INFO
- **Arquivo:linha:** `docs/API_CONTRACTS.md:51-52` (`/api/cron/publish-scheduled`, `/api/cron/retention`)
- **Evidência:** `find src/app/api/cron` → só `deliver/` e `repertoire/`. `GATE_PROGRESS.md` cita `private.run_retention` via `pg_cron`.
- **Recomendação:** atualizar `API_CONTRACTS.md` ou implementar as rotas. Conferir também se `vercel.json`, que não tem `crons`, está de acordo com `HOMOLOGATION.md` (agendamento externo documentado).
- **Status:** COMPROVADO (divergência); se a funcionalidade falta ou só está em outro lugar fica como HIPÓTESE para o agente de arquitetura

### CQ-021 — Cabeçalho `x-nonce` gravado e nunca lido
- **Categoria:** Código morto (provável)
- **Severidade:** INFO
- **Arquivo:linha:** `src/proxy.ts:33`
- **Evidência:** `grep -rn "x-nonce" src` → só a escrita. O Next.js extrai o nonce do cabeçalho `content-security-policy` da requisição (linha 34).
- **Recomendação:** manter, se a intenção for uso futuro em `<Script nonce>`, ou remover. Confiança média (DEAD-009).
- **Status:** HIPÓTESE

### CQ-022 — `catch` vazios e `eslint-disable`: todos justificados
- **Categoria:** Tratamento de erros (verificação positiva)
- **Severidade:** INFO
- **Descrição:** os 5 `catch {}` vazios (`clear-caches.ts:6`, `web-vitals-reporter.tsx:26`, `wake-lock.tsx:17`, `supabase/server.ts:16`, `app-url.server.ts:15`) têm comentário e são casos legítimos de melhor esforço. Os 42 `catch` sem binding convertem o erro em `Result`/`null`/mensagem ao usuário. O único `eslint-disable` (`mfa-settings.tsx:59`, `no-img-element` para QR em data URL) é correto. Não há `console.log` em produção. Os `console.error` registram só `name` ou mensagens sem PII.
- **Status:** COMPROVADO

---

## 5. Pontos positivos verificados

- `tsc` e `eslint` limpos, com tsconfig estrito acima da média (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`).
- Zero `any`, zero `@ts-ignore`, zero TODO/FIXME e nenhum placeholder encontrado.
- `import "server-only"` em 53 arquivos. O service role fica restrito por regra de lint a uma lista fechada de 6 arquivos.
- Contrato `Result<T>` uniforme e tradução de erros PostgREST sem vazar SQL (`lib/result.ts`).
- Nenhum arquivo de `src/` órfão: todos os módulos não-rota são importados (verificado por caminho e nome-base).
- Catálogo JSON de cerca de 2 MB (`worshipcommons.json`) importado só em módulo `server-only`.

## 6. Prioridade de correção sugerida

1. CQ-001 + CQ-002 (parser monetário único, com testes de ponto decimal).
2. CQ-005 e CQ-006 (erros engolidos na exportação LGPD e no Pix).
3. CQ-003 → resolve CQ-004 (tipos gerados do Supabase).
4. CQ-013, CQ-008, CQ-011 e os demais itens LOW.
