# 11 — Auditoria de dependências

Executada pelo agente principal (orquestrador), em modo somente-leitura, em 2026-11-30, no commit `339969f` (branch `audit/full-system-assessment`). Nada foi instalado nem atualizado.

## Metodologia (comandos reais)

| Comando | Resultado |
|---|---|
| `node -v` / `npm -v` | v22.23.5 / 10.9.9 (ambiente de auditoria) |
| `npm audit --json` | `{"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}` |
| `npm outdated --json` | 8 pacotes com versão mais nova (tabela abaixo) |
| `npm ls react react-dom zod` | uma única versão de cada (19.3.1 / 19.3.1 / 4.6.7), todas `deduped` |
| busca de uso de cada pacote em `src/`, `tools/`, `tests/`, configs (`grep` de `from`, `require`, `import()` e CSS `@import`) | ver "Uso" |
| `ls .github` | não existe (sem CI no repositório) |

## Inventário

Produção (19): `@fontsource-variable/merriweather`, `@fontsource-variable/source-sans-3`, `@fontsource/ibm-plex-mono` (importados como CSS em `src/app/layout.tsx:4-8`), `@hookform/resolvers`, `@supabase/ssr`, `@supabase/supabase-js`, `@vercel/oidc` (fixado em `4.0.9`), `class-variance-authority`, `clsx`, `lucide-react`, `next`, `qrcode`, `react`, `react-dom`, `react-hook-form`, `server-only`, `tailwind-merge`, `web-push`, `zod`.

Desenvolvimento (17): `@axe-core/playwright`, `@electric-sql/pglite`, `@playwright/test`, `@tailwindcss/postcss`, `@types/*` (6), `eslint`, `eslint-config-next`, `pg`, `postcss`, `tailwindcss`, `typescript`, `vitest`.

## Desatualizados (`npm outdated`)

| Pacote | Atual | Compatível | Mais recente | Observação |
|---|---|---|---|---|
| @supabase/supabase-js | 2.119.2 | 2.120.0 | 2.120.0 | patch/minor |
| lucide-react | 1.80.0 | 1.84.0 | 1.84.0 | minor |
| @hookform/resolvers | 7.0.9 | 7.0.10 | 7.0.10 | patch |
| postcss | 8.5.33 | 8.5.34 | 8.5.34 | patch |
| @electric-sql/pglite | 0.6.0 | 0.6.1 | 0.6.1 | sem uso (DEP-002) |
| @vercel/oidc | 4.0.9 | 4.0.9 | 5.0.0 | fixado de propósito (a 5.0.0 tinha menos de 2 semanas quando foi adotado) |
| typescript | 6.0.3 | 6.0.3 | 7.0.2 | major |
| eslint | 9.39.5 | 9.39.5 | 10.16.0 | major (verificar compatibilidade com eslint-config-next) |

## Achados

### DEP-001 — Nenhuma vulnerabilidade conhecida nas dependências (INFO)
- Evidência: `npm audit --json` → total 0 em todas as severidades.
- Limite: o `npm audit` só cobre avisos publicados no registro do npm; não substitui análise de código (relatórios 02 e 09).
- Status: COMPROVADO.

### DEP-002 — `@electric-sql/pglite` declarado e não usado (LOW)
- Arquivo: `package.json` (devDependencies).
- Evidência: nenhuma referência fora de `package.json`/`package-lock.json` (`grep -rln "pglite\|electric-sql"`); os testes SQL usam o Postgres real (`supabase/tests/run.sh`) e a pilha E2E usa `pg`. Entrou no scaffold (`git log -S pglite` → commit `1871473`).
- Impacto: instalação mais lenta e maior superfície de dependências, sem benefício.
- Recomendação: remover do `devDependencies` na fase de correção.
- Status: COMPROVADO.

### DEP-003 — Versão de Node divergente entre auditoria/testes e produção, sem `engines` (LOW)
- Evidência: o ambiente local usa Node 22.23.5; os logs de produção da Vercel mostram `runtime=nodejs26.x`. O `package.json` não tem `engines` nem há `.nvmrc`.
- Impacto: os testes rodam numa versão de Node diferente da de produção; uma diferença de comportamento do runtime (ex.: `fetch`, `crypto`, `zlib`) passaria despercebida.
- Recomendação: declarar `"engines": { "node": ">=22 <27" }` (ou a faixa escolhida) e rodar os testes na mesma versão de produção (no CI, quando existir).
- Status: COMPROVADO (versões observadas); impacto é HIPÓTESE.

### DEP-004 — Atualizações menores e de correção disponíveis (INFO)
- Evidência: tabela acima.
- Recomendação: aplicar as atualizações de correção (`supabase-js`, `lucide-react`, `@hookform/resolvers`, `postcss`) num PR próprio, com check/build/testes. As majors (TypeScript 7, ESLint 10) exigem avaliação separada.
- Status: COMPROVADO.

### DEP-005 — Sem pipeline de CI no repositório (MEDIUM)
- Evidência: `.github/` não existe; não há `vercel.json` com checks. Lint, typecheck, testes e testes SQL dependem de execução manual antes do push (regra do CLAUDE.md).
- Impacto: um push direto para `main` pode quebrar a produção sem nenhuma barreira automática. A Vercel só roda o build.
- Recomendação: workflow mínimo de CI com `npm ci`, `npm run check`, `npm run build` e os testes SQL num Postgres de serviço, exigido antes do merge na `main`.
- Status: COMPROVADO. Ver também o relatório 08.

## Verificado e OK
- `react`, `react-dom` e `zod` com uma única versão na árvore (sem duplicação).
- Pacotes só de servidor (`web-push`, `@vercel/oidc`, `server-only`) não aparecem no bundle do cliente (o teste `tests/security/client-bundle.test.ts` proíbe nomes de segredos; resultado registrado no relatório 08).
- `@vercel/oidc` fixado em versão exata.
