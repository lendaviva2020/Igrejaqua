# 10 — Inventário de Código Morto

**Agente:** AGENT 03 — Code Quality Auditor
**Data:** 2026-11-30
**Revisão auditada:** `339969f` (main)
**Relacionado:** `04_CODE_QUALITY_AUDIT.md` (CQ-008, CQ-011, CQ-017, CQ-021) e `11_DEPENDENCY_AUDIT.md` (DEP-002)

## Metodologia

1. **Exports:** a TypeScript Compiler API extraiu os 989 símbolos exportados de `src/**/*.ts(x)`. Para cada um:
   `grep -rlw --include=*.ts --include=*.tsx --include=*.mjs "<símbolo>" src tests tools | grep -vxF <arquivo>`
   → **166** símbolos sem referência em outro arquivo. Desses, **16** aparecem uma única vez no próprio arquivo, ou seja, só na declaração. Os outros 150 são usados internamente e são "exports desnecessários", não código morto.
2. **Entrypoints excluídos por convenção:** `page.tsx`, `layout.tsx`, `route.ts` (`GET/POST`), `not-found.tsx`, `robots.ts`, `sitemap.ts`, `src/proxy.ts` (`proxy`, `config`), `metadata/generateMetadata`. Rotas de API chamadas por agentes externos (`/api/cron/*`, `/api/webhooks/mercadopago`, `/api/payments/mercadopago/callback`) também ficam de fora.
3. **Arquivos órfãos:** para cada arquivo de `src/` que não é rota, busca de `from "…@/<caminho>"`, `from "…/<nome-base>"` e `import("…<nome-base>")` em `src tests tools`. O único candidato, `src/lib/music-theory/index.ts`, era falso positivo: é importado como `@/lib/music-theory` em 7 arquivos.
4. **Rotas sem link:** `grep` do caminho literal de cada rota em `src/` (e `public/sw.js`). Todas têm ao menos uma referência: `/mfa/configurar` via `redirect` em `lib/auth/context.ts:104`, `/redefinir-senha` via `appUrlOrNull("/callback?next=/redefinir-senha")`, `/offline` via `public/sw.js:7` e `/financeiro/exportar` via link em Financeiro.
5. **Registries/mapas considerados:** `NAV_ICONS` (`components/layout/nav-icons.ts`), `SOURCE_ADAPTERS` (`repertoire/sources/adapters.ts`), `PROMPT_VERSIONS`, `EVENT_KIND_LABEL`, o JSON `worshipcommons.json` (importado por `library/catalog.ts`), os scripts do `package.json` e os configs do Playwright (`tools/perf/playwright.perf.config.ts` usa `navigation.bench.ts` e `latency-proxy.ts`; `tools/e2e-stack/start.sh` usa `seed.ts`, `server.ts` e `setup-db.sh`).
6. **Complemento:** `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` → exit 0, sem variáveis, imports ou parâmetros locais não usados.

## Inventário

| ID | Arquivo / símbolo | Tipo | Evidência da busca | Confiança | Recomendação | Risco de remoção |
|---|---|---|---|---|---|---|
| DEAD-001 | `src/modules/churches/actions.ts:39` `acceptInvitationAction` + `:17` `AcceptInvitationSchema` | Server Action não usado | `grep -rn "acceptInvitationAction" src tests tools docs` → só a definição. Fluxo substituído por `joinWithCodeAction` (`:67`), que chama `rpc("accept_invitation")` na linha 89. `AcceptInvitationSchema` só é usado na linha 40. | ALTA | **remover** | Baixo. Sem import, o Next não gera action ID. Confirmar que nenhum form antigo em cache de cliente PWA o referencia (o build gera IDs novos a cada deploy). |
| DEAD-002 | `src/lib/ai/prompts/schedule.ts:4` `SCHEDULE_PROMPT_VERSION` | Constante não usada | `grep -rn "SCHEDULE_PROMPT_VERSION" src tests tools` → 1 ocorrência (a declaração). O orquestrador usa `PROMPT_VERSIONS.schedule` (`orchestrator.ts:77`). | ALTA | **remover** | Nulo |
| DEAD-003 | `src/lib/ai/schemas/assist.ts:10,22,31,55` tipos `ContentDraftOutput`, `BibleExplainOutput`, `PastoralInsightsOutput`, `ChordDraftOutput` | Tipos não usados | `grep -rlw <tipo> src tests tools` → 0 arquivos externos; 1 ocorrência no próprio arquivo, a declaração. Os consumidores usam `z.infer` local ou o retorno de `parse…`. | ALTA | remover (ou manter como documentação de contrato) | Nulo (só tipo) |
| DEAD-004 | `src/lib/music-theory/index.ts:6` `Accidental`; `:26` `ParsedNote` | Tipos não usados | `grep -rnw "Accidental\|ParsedNote" src tests tools` → só as declarações. | ALTA | remover | Nulo (só tipo) |
| DEAD-005 | `src/lib/supabase/server.ts:23` `SupabaseServerClient` | Tipo não usado | `grep -rnw "SupabaseServerClient" src tests tools` → só a declaração. | ALTA | remover, ou manter para ser usado na tipagem do CQ-003 | Nulo |
| DEAD-006 | Tipos de entrada `z.input`: `DeclareUnavailabilityInput` (`availability/schemas.ts:14`), `CreateContentInput` (`content/schemas.ts:22`), `CreateChargeInput` (`contributions/schemas.ts:23`), `InviteInput` (`members/schemas.ts:7`), `CreatePrayerInput` (`prayer/schemas.ts:6`), `CreateSongInput` (`repertoire/schemas.ts:40`), `AddLineupInput` (`schedules/schemas.ts:12`) | Tipos não usados | `grep -rlw <tipo>` → 0 externos, 1 ocorrência (declaração). Os formulários tipam com `FormValues` próprio ou inferem do schema. | ALTA | remover, ou passar a usá-los nos `useForm<…>` para evitar tipos paralelos | Nulo (só tipo) |
| DEAD-007 | `package.json:43` devDependency `@electric-sql/pglite` | Dependência não usada | `grep -rn "pglite\|electric-sql" --exclude-dir=node_modules .` → só `package.json` e o relatório 11. Testes SQL usam `psql` (`supabase/tests/run.sh`). | ALTA | **remover** | Baixo (só dev) |
| DEAD-008 | `tools/e2e-stack/compose-shots.ts` | Script utilitário sem referência | Não aparece em `package.json`, `start.sh`, configs nem `docs/` (`grep -rln "compose-shots"` → só arquivos gerados como `tsconfig.tsbuildinfo`). Uso manual (`npx tsx …`) para montar capturas em `.stack/composites`. | MÉDIA | **manter**, documentando em `docs/E2E_STACK.md` ou adicionando um script npm | Baixo, mas perde uma ferramenta de revisão visual |
| DEAD-009 | `src/proxy.ts:33` `headers.set("x-nonce", nonce)` | Cabeçalho escrito e nunca lido | `grep -rn "x-nonce" src` → só a escrita. O Next 16 lê o nonce do cabeçalho `content-security-policy` da requisição (linha 34). | MÉDIA | **investigar** (manter, se houver plano de `<Script nonce>` manual) | Baixo. Confirmar com E2E de CSP (`tests/e2e`) antes de remover. |
| DEAD-010 | 150 exports usados só no próprio arquivo, por exemplo `unavailableMessage` (`lib/ai/assist.ts:78`), `DEFAULT_GATEWAY_MODEL` (`lib/ai/config.ts:48`), `servesInMinistry` (`lib/permissions/visibility.ts:14`), `lyricsOf` (`lib/ai/validators/chords.ts:34`), `pitchClassToName` (`lib/music-theory/index.ts:59`), `appUrl` (`lib/app-url.server.ts:24`), `PAGE_SIZE` (`library/catalog.ts:66`), `MIN_CENTS/MAX_CENTS` (`contributions/schemas.ts:6-7`), `OVERVIEW_DAYS`, `CHARGE_STATUSES`, `BIBLE_API_BASE`, `DEFAULT_TRANSLATION`, `PUBLIC_NOINDEX_PREFIXES`, `PROTECTED_PREFIXES`, `SONG_SOURCE_TYPES`, adapters `youTubeAdapter/spotifyAdapter/cifraClubAdapter/letrasAdapter/genericAdapter`; mais cerca de 120 tipos de props e retorno | Export desnecessário (**não** é código morto) | 0 arquivos externos, mas 2 ou mais ocorrências no próprio arquivo. Os adapters são consumidos via registry `SOURCE_ADAPTERS` → `resolveSource`. | ALTA (de que são usados internamente) | **manter** o código; opcionalmente retirar `export` dos valores | Nulo para o código; retirar `export` pode quebrar testes futuros que queiram importá-los |
| DEAD-011 | `src/lib/music-theory/index.ts` (arquivo) | Falso positivo | A busca por nome-base `index` falhou; `grep -rn "music-theory" src tests` → 7 importadores. | ALTA (de que **não** é morto) | **manter** | — |
| DEAD-012 | `tools/perf/navigation.bench.ts`, `tools/perf/latency-proxy.ts` | Falso positivo (entrypoint por config) | Referenciados por `tools/perf/playwright.perf.config.ts` (`testMatch: /navigation\.bench\.ts/`) e pelo script `perf:bench`. | ALTA (de que **não** é morto) | **manter** | — |
| DEAD-013 | `tools/library/build-worshipcommons.ts` | Falso positivo (gerador) | Gera `src/modules/repertoire/library/worshipcommons.json`, citado em `library/catalog.ts:7` e `docs/UX_DESIGN.md`. Sem script npm. | ALTA (de que **não** é morto) | **manter**; sugerido um script `library:build` | — |
| DEAD-014 | `tools/supabase/auth-emails.ts` | Falso positivo | Importado por `tests/unit/auth-emails.test.ts` e citado em `docs/HOMOLOGATION.md`. | ALTA (de que **não** é morto) | **manter** | — |

## Resumo por confiança

| Confiança | Itens mortos (recomendados para remover ou investigar) | Itens verificados como vivos (falso positivo ou export interno) |
|---|---|---|
| ALTA | 7 (DEAD-001 a DEAD-007) | 5 (DEAD-010 a DEAD-014) |
| MÉDIA | 2 (DEAD-008, DEAD-009) | — |
| BAIXA | 0 | — |

**Volume estimado de remoção segura:** cerca de 20 linhas (DEAD-001/002), cerca de 15 declarações de tipo (DEAD-003 a DEAD-006) e uma devDependency (DEAD-007). Nenhum componente React, rota ou arquivo de `src/` inteiro está morto.

## Observações

- Nenhuma rota do App Router está sem caminho de acesso.
- Nenhum arquivo de teste importa módulo inexistente (`tsc` passa).
- A remoção não deve ser feita nesta auditoria (somente leitura). Cada item precisa de commit próprio com `npm run check` e `npm run build` verdes, conforme o `CLAUDE.md`.
