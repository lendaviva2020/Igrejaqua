# 05 — Auditoria de Frontend & UX (AGENT 04)

- **Data:** 2026-11-30
- **Commit auditado:** `339969f` (feat(repertório): Smart Song Finder & Chord Library)
- **Escopo:** `src/app/**` (todos os grupos de rotas), `src/components/**`, `src/app/globals.css`
- **Natureza:** auditoria forense **somente leitura**, análise **estática** do código. Nenhum arquivo do repositório foi alterado além deste relatório. Não foi executado `next build`, `next dev` nem navegador (o app local depende de variáveis de ambiente bloqueadas por hook). Nada foi acessado em produção.

---

## 1. Resumo executivo

O frontend está coeso: tokens "Noite & Âmbar" usados de forma consistente, nenhum emoji usado como ícone (busca por faixas Unicode de emoji em `src/**/*.ts(x)` sem resultados), nenhum dado fictício na interface do app, todos os links internos apontam para rotas que existem, a navegação reaproveita as mesmas capacidades (`can()`) que as páginas verificam, e os contrastes de **texto** passam com folga no WCAG AA (o menor par de texto medido é `perigo` sobre `superficie-2`, 5,30:1).

Os problemas relevantes são estruturais e de robustez:

1. **Não existe nenhum `error.tsx` nem `global-error.tsx`** no projeto. Qualquer exceção no servidor (Supabase fora do ar, `ForbiddenError`, falha de parse) derruba a página inteira na tela padrão do Next, em inglês, sem o shell do app e sem botão para tentar de novo.
2. **No Modo Palco, "Pausar" não funciona em toque.** O ouvinte global de `touchstart` pausa a rolagem e o `click` do mesmo toque inverte o estado de volta para "rolando".
3. **Não existe nenhum `loading.tsx` nem `<Suspense>`.** Como todas as páginas são dinâmicas (`await connection()` no layout raiz), as navegações por links de conteúdo (cartões, listas, "Ver detalhes") não dão nenhum retorno até o servidor responder.
4. **IDs duplicados e `aria-describedby` quebrado** nos componentes de formulário compartilhados (`ActionForm`/`FormField`) quando um formulário se repete numa página, ou quando o rótulo vira o ID (com espaços).
5. **Ações sensíveis sem confirmação**: trocar o papel de um membro (até para Administração) dispara no `onChange` do `<select>`; remover integrante do ministério, remover a chave Pix, desconectar o Mercado Pago, gerar ou desativar o link da igreja e remover o autenticador MFA também executam sem confirmação.

### Contagem por severidade

| Severidade | Qtd |
|---|---|
| CRITICAL | 0 |
| HIGH | 2 |
| MEDIUM | 8 |
| LOW | 11 |
| INFO | 5 |
| **Total** | **26** |

---

## 2. Metodologia

1. Inventário com `find src/app` e `find src/components`, mais uma busca específica por `loading.tsx`, `error.tsx`, `global-error.tsx`, `not-found.tsx` e `template.tsx`.
2. Leitura integral de todos os `page.tsx` e `layout.tsx` e de todos os componentes cliente (58 arquivos com `"use client"`) e de servidor em `src/components`.
3. Navegação: comparação de `src/components/layout/navigation.ts` com as guardas (`notFound()`/`can()`) de cada página, e extração de todos os destinos de `href`/`push`/`replace`/`redirect` (regex), conferidos contra as rotas existentes.
4. Contraste: cálculo da luminância relativa (fórmula WCAG 2.x) de todos os pares texto/fundo e borda/fundo dos tokens de `globals.css`, com script Python (resultados na seção 5).
5. Hidratação: busca por `Intl.`, `toLocale`, `new Date`, `Date.now`, `Math.random`, `window.`, `document.`, `navigator.` e `useSearchParams` nos componentes cliente.
6. Formulários: para cada formulário foram verificados rótulo, `aria-invalid`/`aria-describedby`, estado pendente/desabilitado, envio duplo, tratamento do `Result` da Server Action e perda de dados.
7. Os achados marcados **COMPROVADO** foram verificados pela leitura do código com o trecho citado. Os marcados **HIPÓTESE** dependem de comportamento de navegador/dispositivo que não foi executado.

---

## 3. Inventário de rotas

Legenda: L = `loading.tsx`, E = `error.tsx`. **Nenhuma rota tem L nem E** (o projeto inteiro não tem esses arquivos). A única fronteira especial é `src/app/not-found.tsx`, na raiz.

### 3.1 Layouts

| Arquivo | Função | Observações |
|---|---|---|
| `src/app/layout.tsx` | Raiz: fontes, `lang="pt-BR"`, `await connection()` (tudo dinâmico por causa do nonce da CSP), SW e Web Vitals | Sem `global-error.tsx` |
| `src/app/(app)/layout.tsx` | Shell autenticado (`resolveChurchContext`, contagem de não lidas, link "Pular para o conteúdo") | Lança erro sem fronteira se a consulta falhar |
| `src/app/(auth)/layout.tsx` | Cartão central com `<main>` | — |
| `src/app/(onboarding)/layout.tsx` | `requireUser()`, `<main>` | — |
| `src/app/(stage)/layout.tsx` | Fundo `palco` | **Sem `<main>`** |
| `(marketing)` | Sem layout próprio | Cada página tem o próprio cabeçalho |

### 3.2 Páginas

| Rota | Arquivo | Quem acessa | L/E | Observações |
|---|---|---|---|---|
| `/` | `(marketing)/page.tsx` | Público | –/– | Landing com JSON-LD, skip link e ilustrações sem dados |
| `/privacidade`, `/termos` | `(marketing)/*/page.tsx` | Público | –/– | `LegalPage` sem skip link e `<main>` sem `id` |
| `/offline` | `(marketing)/offline/page.tsx` | Público (fallback do SW) | –/– | noindex |
| `/login` | `(auth)/login` | Público | –/– | RHF + zod; aviso de link expirado |
| `/cadastro` | `(auth)/cadastro` | Público | –/– | Rádios em cartão com alvo de toque de cartão inteiro |
| `/recuperar-senha`, `/redefinir-senha` | `(auth)/…` | Público / sessão de recuperação | –/– | — |
| `/mfa`, `/mfa/configurar` | `(auth)/mfa/…` | Logado | –/– | Campo de código com borda `linha` (FE-006) |
| `/callback` | `(auth)/callback/route.ts` | OAuth | n/a | Route handler |
| `/selecionar-igreja` | `(onboarding)/selecionar-igreja` | Logado | –/– | `SwitchChurchButton` ignora erro (FE-010) |
| `/entrar/[codigo]` | `(onboarding)/entrar/[codigo]` | Logado | –/– | Código validado por regex |
| `/palco/[versionId]` | `(stage)/palco/[versionId]` | Membro da igreja | –/– | FE-002 |
| `/dashboard` | `(app)/dashboard` | Membro (blocos extras para admin) | –/– | Atalhos gerados de `buildNavigation` |
| `/agenda`, `/agenda/[eventId]` | `(app)/agenda/…` | Membro; criação com `event.manage` | –/– | Pulo de cabeçalho h1→h3 (FE-013) |
| `/repertorio`, `/repertorio/[songId]`, `/repertorio/biblioteca` | `(app)/repertorio/…` | Membro; gestão com `repertoire.manage` | –/– | Busca e filtros por GET |
| `/ministerios`, `/ministerios/[ministryId]` | `(app)/ministerios/…` | Staff vê todos; membro vê os seus (`canSeeMinistry`) | –/– | FE-004, FE-007 |
| `/disponibilidade` | `(app)/disponibilidade` | `canSeeAvailability` (mesma regra do menu) | –/– | — |
| `/oracao` | `(app)/oracao` | Membro | –/– | — |
| `/comunicados` | `(app)/comunicados` | Membro; publicar por capacidade | –/– | FE-018 |
| `/celulas`, `/celulas/[cellId]` | `(app)/celulas/…` | Membro; gestão `cell.manage` ou líder | –/– | FE-011 |
| `/familias` | `(app)/familias` | `family.view` no menu; a página também abre para quem tem família cadastrada | –/– | FE-004, INFO FE-026 |
| `/visitantes` | `(app)/visitantes` | `visitor.manage` | –/– | FE-004 |
| `/membros` | `(app)/membros` | `member.invite` (admin) | –/– | FE-007 |
| `/biblia`, `/biblia/[livro]/[capitulo]` | `(app)/biblia/…` | Membro | –/– | Erro do provedor tratado na própria página (bom) |
| `/contribuir`, `/contribuir/[chargeId]` | `(app)/contribuir/…` | Membro; revisão e estorno `finance.manage` | –/– | FE-017 |
| `/financeiro` (+ `/financeiro/exportar` route) | `(app)/financeiro` | `finance.manage` | –/– | FE-004, FE-011 |
| `/notificacoes` | `(app)/notificacoes` | Membro | –/– | FE-019 |
| `/configuracoes` | `(app)/configuracoes` | Membro; seções de admin | –/– | FE-009, FE-005 |
| 404 | `src/app/not-found.tsx` | Todos | n/a | FE-014 |

Rotas de API (`/api/*`) são cobertas por outros agentes. Do ponto de vista do frontend, as chamadas `fetch('/api/ai/schedule')`, `/api/ai/runs/[runId]`, `/api/me/export` e `/api/payments/mercadopago/connect` apontam para handlers que existem.

---

## 4. Achados

### FE-001 — Nenhuma fronteira de erro (`error.tsx`/`global-error.tsx`) em todo o app
- **Categoria:** Estados de erro / Resiliência
- **Severidade:** HIGH
- **Arquivo:linha:** ausência em `src/app/**`. Pontos que lançam erro: `src/app/(app)/layout.tsx:12-13`, todas as `page.tsx` com `await` de consultas (ex.: `src/app/(app)/dashboard/page.tsx:26-31`) e `src/app/(app)/biblia/[livro]/[capitulo]/page.tsx:42` (relança erros que não são `BibleUnavailableError`).
- **Descrição:** `find src -name error.tsx -o -name global-error.tsx` não retorna nada. Exceções de servidor (consulta Supabase com `error`, `ForbiddenError`, falha de rede, Zod que lança) e exceções de renderização no cliente (por exemplo `new URL(source.url)` em `song-form.tsx:99`) caem na tela padrão do Next: em inglês ("Application error: a server-side exception has occurred…"), sem o shell e a navegação, sem botão "Tentar de novo" e sem a identidade visual. Isso vale também para o layout `(app)`: se `countUnreadNotifications` falhar, nenhuma página autenticada abre.
- **Evidência:** saída de `find` mostra apenas `src/app/not-found.tsx`.
- **Como reproduzir:** tornar o Supabase indisponível (ou fazer qualquer consulta retornar `error`) e abrir `/dashboard`.
- **Impacto:** a pessoa fica sem saída e sem mensagem útil, numa interface em outro idioma. Isso viola a diretriz de comunicação em pt-BR e o padrão de estados de erro do `UX_DESIGN.md`.
- **Recomendação:** criar `src/app/global-error.tsx` (com `<html>`/`<body>` próprios), `src/app/(app)/error.tsx` (mensagem em pt-BR, botão `reset()` e link para o painel, mantendo o shell) e um `error.tsx` em `(auth)`, `(onboarding)` e `(stage)` (no Palco, oferecer voltar ao repertório).
- **Status:** COMPROVADO

### FE-002 — Modo Palco: o botão "Pausar" não pausa em telas de toque (e "+/−" interrompem a rolagem)
- **Categoria:** Interação / Bug funcional
- **Severidade:** HIGH
- **Arquivo:linha:** `src/app/(stage)/palco/[versionId]/stage-controls.tsx:36-38` e `:72`
- **Descrição:** com a rolagem ativa, é registrado `window.addEventListener("touchstart", interrupt)`, que chama `setPlaying(false)`. Ao tocar em "Pausar", o `touchstart` borbulha até `window` e põe `playing` em `false`. Em seguida, o `click` do mesmo toque executa `setPlaying((p) => !p)`, que inverte `false` para `true`. A rolagem continua (ou recomeça). O mesmo `touchstart` também para a rolagem quando a pessoa toca em "Rolar mais rápido" ou "Rolar mais devagar", porque esses botões não religam `playing`.
- **Evidência:**
  ```tsx
  const interrupt = (): void => setPlaying(false);
  window.addEventListener("touchstart", interrupt, { passive: true });
  …
  <button … onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
  ```
- **Como reproduzir:** num celular ou tablet, abrir `/palco/<id>`, tocar em "Rolar" e depois em "Pausar": a tela continua rolando.
- **Impacto:** o Palco é usado justamente em celular ou tablet durante o culto. Sem conseguir pausar, o músico precisa rolar manualmente (o que interrompe a rolagem) ou sair da tela.
- **Recomendação:** ignorar `touchstart` cujo `target` esteja dentro da barra de controles (por exemplo, `if (controlsRef.current?.contains(e.target as Node)) return;`), ou registrar o ouvinte no conteúdo da cifra e não em `window`.
- **Status:** COMPROVADO (análise estática da ordem de eventos `touchstart` → `click`; não foi executado em dispositivo)

### FE-003 — Nenhum `loading.tsx`/`Suspense`: navegações sem retorno visual
- **Categoria:** Estados de carregamento / Performance percebida
- **Severidade:** MEDIUM
- **Arquivo:linha:** ausência em `src/app/**`. `src/app/layout.tsx:44` (`await connection()` torna tudo dinâmico).
- **Descrição:** todas as rotas são renderizadas por requisição e várias fazem 5 a 9 consultas (`agenda/[eventId]/page.tsx:35-47`). Só os itens do menu têm indicador (`PendingMark` com `useLinkStatus`). Links de conteúdo (cartões da agenda, "Ver detalhes", lista de músicas, contribuições, atalhos do painel com `prefetch={false}`) não mostram nada até o servidor responder, e não há esqueleto da página.
- **Evidência:** `grep -rn "Suspense\|loading" src/app` não encontra fronteiras.
- **Como reproduzir:** em rede 3G, tocar num evento da agenda: a tela fica parada sem indicação.
- **Impacto:** toques repetidos, sensação de travamento e pior INP percebido.
- **Recomendação:** `src/app/(app)/loading.tsx` com um esqueleto leve nos tokens (dentro do shell), mais `Suspense` em blocos lentos (IA, Bíblia).
- **Status:** COMPROVADO

### FE-004 — IDs duplicados em formulários repetidos (rótulo associado ao campo errado)
- **Categoria:** Acessibilidade (WCAG 1.3.1, 4.1.2) / Formulários
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/components/shared/action-form.tsx:74,86` (`id={\`f-${name}\`}`), `src/components/shared/form-field.tsx:12`. Ocorrências:
  - `/financeiro`: `EntryForm` e `CategoryForm` têm `SelectField name="kind"`, as duas com `id="f-kind"` (`finance-client.tsx:12,21`). `VoidEntryForm` repete `id="f-reason"` em cada lançamento (`finance-client.tsx:40`).
  - `/familias`: `AddMemberForm` por família repete `f-membershipId`, `f-fullName`, `f-relation` e `f-birthDate` (`families-client.tsx:14-22`).
  - `/visitantes`: `FollowupForm` por visitante repete `f-kind` e `f-note` (`visitors-client.tsx:25-26`).
  - `/ministerios/[id]`: cada `MemberCard` e o `AddMemberForm` usam `FormField label="Instrumentos (separe por vírgula)"` sem `name`, com o mesmo ID (`members-client.tsx:42,84-85`).
- **Descrição:** com IDs repetidos, `<label for>` aponta para o primeiro elemento do documento. Clicar no rótulo do segundo formulário foca o campo do primeiro, e leitores de tela podem anunciar o rótulo errado. O HTML fica inválido.
- **Evidência:** `<select id={\`f-${name}\`} …>` e `const fieldId = id ?? \`f-${props.name ?? label}\`;`
- **Como reproduzir:** em `/financeiro`, clicar no rótulo "Tipo" de "Nova categoria": o foco vai para o "Tipo" de "Novo lançamento".
- **Impacto:** formulários de tesouraria e cadastro confusos para quem usa teclado ou leitor de tela.
- **Recomendação:** gerar os IDs com `useId()` em `FormField`, `SelectField` e `TextAreaField`, como já fazem `SongFinder` e `PaymentSettings`.
- **Status:** COMPROVADO

### FE-005 — IDs derivados do rótulo contêm espaços: `aria-describedby` de dica e erro quebra
- **Categoria:** Acessibilidade / Formulários
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/components/shared/form-field.tsx:12-13,21`. Casos com dica ou erro: `src/app/(app)/configuracoes/payment-settings.tsx:96,98,99` ("Chave Pix", "Nome do recebedor", "Cidade").
- **Descrição:** sem `name`, o ID vira `f-Chave Pix`, e `aria-describedby="f-Chave Pix-err f-Chave Pix-hint"` é lido como lista de IDs separada por espaço (`f-Chave`, `Pix-err`…), nenhum dos quais existe. A dica ("Até 25 letras, sem acento.") e o erro de validação do servidor não são anunciados. O mesmo padrão aparece em vários `FormField` sem `name` (ContentForm, ProfileForm, ChurchForm, ChargeForm, AvailabilityForm, InviteForm), que hoje não têm dica ou erro e por isso não quebram, mas também geram IDs inválidos.
- **Evidência:** `aria-describedby={[error ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ")}` com `errorId = \`${fieldId}-err\``.
- **Como reproduzir:** em `/configuracoes` (admin), salvar uma chave Pix inválida com leitor de tela: o erro do campo não é anunciado com o campo.
- **Impacto:** quem usa leitor de tela não ouve os requisitos (o limite de 25 e de 15 caracteres do Pix) nem os erros.
- **Recomendação:** mesma correção do FE-004 (`useId()`). Nunca derivar IDs do rótulo.
- **Status:** COMPROVADO

### FE-006 — Contraste não textual insuficiente nas bordas de campos (WCAG 1.4.11)
- **Categoria:** Acessibilidade / Contraste
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/app/(app)/biblia/page.tsx:30,34` (input e select `border-linha`), `src/app/(auth)/mfa/mfa-challenge-form.tsx:28`, `src/components/security/mfa-settings.tsx:64` (código MFA `border-linha`). Campos `border-borda` dentro de `bg-superficie-2` em `ministerios/[ministryId]/members-client.tsx:76-85`.
- **Descrição:** `linha` (#2b3856) sobre `fundo` dá **1,58:1** e sobre `superficie` **1,41:1**. O campo `bg-fundo` dentro do cartão `bg-superficie` também não se distingue (≈1,1:1). `borda` sobre `superficie-2` dá **2,89:1**, abaixo de 3:1. O limite do campo é a única pista visual de onde digitar.
- **Evidência:** cálculos da seção 5.
- **Como reproduzir:** abrir `/mfa` ou `/biblia`: o contorno do campo é quase invisível.
- **Impacto:** pessoas com baixa visão (e qualquer pessoa sob luz forte) não localizam o campo. Falha WCAG 2.2 AA 1.4.11.
- **Recomendação:** usar sempre `border-borda` (3,73:1 em `fundo`) nos controles e clarear levemente `--color-borda` (por exemplo, para ≥3:1 sobre `superficie-2`), ou evitar `superficie-2` atrás de campos.
- **Status:** COMPROVADO (cálculo)

### FE-007 — Ações sensíveis ou destrutivas sem confirmação
- **Categoria:** UX / Prevenção de erro (WCAG 3.3.4 por analogia)
- **Severidade:** MEDIUM
- **Arquivo:linha:**
  - `src/app/(app)/membros/members-client.tsx:87` mudar o papel no `onChange` do `<select>` (inclusive para **Administração**). `:90` Suspender. `:123-124` "Gerar novo link" e "Desativar" (invalidam o link na hora). `:150` Recusar pedido.
  - `src/app/(app)/ministerios/[ministryId]/members-client.tsx:89` "Remover do ministério" (variante `danger`, sem confirmação).
  - `src/app/(app)/configuracoes/payment-settings.tsx:85` remover a chave Pix. `:122` desconectar o Mercado Pago.
  - `src/components/security/mfa-settings.tsx:47` remover o autenticador.
  - `src/app/(app)/comunicados/content-actions.tsx:20` e `src/app/(app)/oracao/prayer-actions.tsx:25` Arquivar.
- **Descrição:** um toque acidental (ou rolar a roda do mouse sobre o `<select>` focado) muda o papel de outra pessoa e dá a ela poderes de administração imediatamente. Outras ações cortam o recebimento de contribuições ou o acesso sem pedir confirmação. Em contraste, famílias, visitantes, células e estorno já pedem confirmação.
- **Evidência:** `<select … onChange={(e) => run(() => changeMemberRoleAction({ membershipId, role: e.target.value }))}>`
- **Como reproduzir:** em `/membros`, escolher outro papel na lista: a mudança é gravada na hora.
- **Impacto:** escalada de privilégio acidental e interrupção de contribuições ou do link de entrada.
- **Recomendação:** troca de papel com botão "Salvar" ou com confirmação explícita (principalmente ao promover a Administração). Usar o padrão `confirmMessage` do `ActionButton` ou o mesmo bloco de confirmação do estorno nas demais ações.
- **Status:** COMPROVADO

### FE-008 — Folha "Menu" modal com `md:hidden` pode deixar a página inerte ao girar o aparelho
- **Categoria:** Responsividade / Modal
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/components/layout/mobile-nav.tsx:73,107`. `src/app/globals.css` (`html:has(.folha-menu[open]) { overflow: hidden; }`).
- **Descrição:** a folha é aberta com `showModal()`, o que deixa o resto do documento inerte. Se a largura passar a ser ≥768px com a folha aberta (celular grande girado para paisagem, janela redimensionada), `md:hidden` aplica `display:none` ao `<dialog>` ainda aberto. A página fica inerte, sem rolagem, e não há nada visível para fechar (só a tecla Esc, que não existe em celular).
- **Evidência:** `className="folha-menu … md:hidden"` + `sheet.current?.showModal()`.
- **Como reproduzir:** num celular com largura em paisagem ≥768px (por exemplo, 932px), abrir o Menu em retrato e girar o aparelho.
- **Impacto:** app travado até recarregar.
- **Recomendação:** fechar a folha num `matchMedia("(min-width: 768px)")` `change`, ou não esconder o `<dialog>` com `display:none` quando estiver `[open]`.
- **Status:** HIPÓTESE (depende do comportamento do navegador; não foi executado)

### FE-009 — Configurações embute o formulário de "Nova senha" do fluxo de autenticação (dois `<h1>` e texto fora de contexto)
- **Categoria:** Semântica / UX
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/(app)/configuracoes/page.tsx:11,33`. `src/app/(auth)/redefinir-senha/new-password-form.tsx:27-29,35`.
- **Descrição:** a página já tem `<h1>Configurações</h1>` (PageHeader) e o formulário reaproveitado renderiza outro `<h1>Nova senha</h1>` (e, após o sucesso, `<h1>Senha alterada</h1>` com o link "Ir para o painel"). Além disso, o erro mostra "Pedir novo link", que só faz sentido no fluxo de recuperação.
- **Impacto:** a estrutura de cabeçalhos fica confusa para leitores de tela, e o texto não combina com o contexto.
- **Recomendação:** dar ao formulário uma prop de nível ou contexto de cabeçalho ("settings" vs "recovery").
- **Status:** COMPROVADO

### FE-010 — Falhas silenciosas: ações cujo `Result` é ignorado
- **Categoria:** Tratamento de erro / Feedback
- **Severidade:** MEDIUM
- **Arquivo:linha:** `src/app/(onboarding)/selecionar-igreja/church-forms.tsx:27` (`SwitchChurchButton`: se `!r.ok`, nada acontece). `src/app/(app)/disponibilidade/availability-form.tsx:53`. `src/app/(app)/membros/members-client.tsx:63` (Revogar). `src/app/(app)/notificacoes/read-buttons.tsx:11,17`. `src/app/(app)/repertorio/favorite-button.tsx:15` e `src/app/(app)/repertorio/[songId]/collection-toggles.tsx:16` (otimistas: revertem sem mensagem).
- **Descrição:** o botão volta ao estado normal e a lista é recarregada sem nenhuma mensagem. A pessoa não sabe se a ação funcionou.
- **Evidência:** `start(async () => { await removeUnavailabilityAction({ id }); router.refresh(); })`
- **Impacto:** no onboarding, o botão "Entrar" na igreja pode não fazer nada visível. Em geral, o retorno é inconsistente com o resto do app, que mostra `role="alert"`.
- **Recomendação:** padronizar com `ActionButton` (que já exibe o erro) ou exibir `r.error.message`.
- **Status:** COMPROVADO

### FE-011 — Datas e fusos: "hoje" e "mês atual" em UTC; formatação sem `timeZone`
- **Categoria:** Dados exibidos / Hidratação
- **Severidade:** LOW
- **Arquivo:linha:**
  - `src/app/(app)/financeiro/page.tsx:26-27,35`: mês corrente e `today` (valor padrão e `max` da data do lançamento) em UTC.
  - `src/app/(app)/celulas/cells-client.tsx:41`: `max={new Date().toISOString().slice(0,10)}` calculado **no cliente durante o render**.
  - `src/app/(app)/configuracoes/page.tsx:18`, `src/app/(app)/membros/page.tsx:14` e `src/app/(onboarding)/selecionar-igreja/page.tsx:8`: `Intl.DateTimeFormat` sem `timeZone` (usa o fuso do servidor, UTC na Vercel).
- **Descrição:** no Brasil (UTC−3), entre 21h e meia-noite o "hoje" já é o dia seguinte. No último dia do mês, `/financeiro` abre no mês seguinte e permite lançar com data de amanhã. Prazos e datas de convite podem aparecer um dia adiantados. No caso das células, o atributo `max` calculado no SSR e no cliente pode divergir perto da meia-noite UTC e gerar um aviso de hidratação.
- **Impacto:** relatório mensal e datas de lançamento podem ficar errados, além de um risco pequeno de erro de hidratação.
- **Recomendação:** usar o fuso da igreja (`getChurchTimezone`) para "hoje" e "mês atual" no servidor e repassar ao cliente como prop. Definir `timeZone` em todos os formatadores.
- **Status:** COMPROVADO (lógica). Divergência de hidratação: HIPÓTESE

### FE-012 — Erros de `SelectField`/`TextAreaField` e erros gerais não ligados ao campo
- **Categoria:** Acessibilidade / Formulários
- **Severidade:** LOW
- **Arquivo:linha:** `src/components/shared/action-form.tsx:75-76,87-88`. Formulários com estado próprio que mostram só uma mensagem geral: `comunicados/content-form.tsx:40,78`, `configuracoes/settings-client.tsx:31,51`, `disponibilidade/availability-form.tsx:22`, `contribuir/charge-form.tsx:22`, `membros/members-client.tsx:24`.
- **Descrição:** `SelectField` e `TextAreaField` aplicam `aria-invalid`, mas o `<p role="alert">` não tem ID e não é referenciado por `aria-describedby`. Nos formulários com estado próprio, o erro de validação (primeiro issue do zod) aparece num parágrafo geral, sem destacar nem focar o campo.
- **Impacto:** ao navegar de volta ao campo, a pessoa não ouve qual erro corrigir.
- **Recomendação:** ligar o erro por `aria-describedby`, marcar `aria-invalid` no campo do issue (`issue.path[0]`) e focar o primeiro campo inválido.
- **Status:** COMPROVADO

### FE-013 — Hierarquia de cabeçalhos com saltos
- **Categoria:** Acessibilidade (1.3.1) / Semântica
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/(app)/agenda/[eventId]/page.tsx:54` (sessões em `<h3>` logo após o `<h1>`, sem `<h2>`), com painéis em `<h4>` (`lineup-panel.tsx:44`, `setlist-panel.tsx:27`, `attendance-panel.tsx:31`). Também FE-009.
- **Impacto:** a navegação por cabeçalhos no leitor de tela fica desorganizada.
- **Recomendação:** sessões em `<h2>` e painéis em `<h3>`.
- **Status:** COMPROVADO

### FE-014 — `notFound()` dentro do app autenticado mostra a 404 da raiz, sem o shell e com "Entrar"
- **Categoria:** Estados de erro / Navegação
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/not-found.tsx:9-22`. Chamadas em `(app)` (ex.: `membros/page.tsx:18`, `financeiro/page.tsx:24`, `agenda/[eventId]/page.tsx:28,31`).
- **Descrição:** sem `not-found.tsx` em `(app)`, quem já está logado e abre um evento apagado (por exemplo, por um link de notificação) perde a navegação e vê o botão "Entrar".
- **Recomendação:** `src/app/(app)/not-found.tsx` dentro do shell, com link para o Painel.
- **Status:** COMPROVADO (comportamento documentado do App Router: o `notFound()` usa a fronteira `not-found` mais próxima)

### FE-015 — Alvos de toque abaixo de 44px (diretriz do projeto)
- **Categoria:** Responsividade / Toque
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/(marketing)/page.tsx:206-208` e `src/components/marketing/site-footer.tsx:17-20` (`min-h-8` = 32px). `src/app/(app)/repertorio/song-finder.tsx:149` (abas `min-h-10`). `src/app/(app)/repertorio/[songId]/collection-toggles.tsx:14` (`min-h-10`). `src/components/engagement/responders-list.tsx:10` (`min-h-9`).
- **Descrição:** atende ao WCAG 2.5.8 AA (24px), mas não aos 44px adotados no restante do projeto (botões `min-h-11`).
- **Recomendação:** `min-h-11` nesses controles.
- **Status:** COMPROVADO

### FE-016 — Regiões `aria-live` montadas junto com o conteúdo (anúncio não confiável)
- **Categoria:** Acessibilidade / Live regions
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/(app)/dashboard/pastoral-insights.tsx:36`, `src/app/(app)/repertorio/chord-ai-panel.tsx:79`, `src/components/bible/explain-passage.tsx:42`.
- **Descrição:** o contêiner com `aria-live="polite"` só é inserido quando o resultado chega. Vários leitores de tela só anunciam mudanças em regiões que já existiam antes. O resultado da IA pode passar despercebido. (Os componentes `Feedback`, `CollectionForm` e `AiDraftPanel` fazem certo: deixam a região sempre montada.)
- **Recomendação:** manter uma região de status sempre montada ("Sugestões prontas abaixo") ou mover o foco para o título do resultado.
- **Status:** COMPROVADO (padrão de código). Efeito no leitor de tela: HIPÓTESE

### FE-017 — "Copiar código Pix" sem tratamento de falha
- **Categoria:** Interação / Erro
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/(app)/contribuir/[chargeId]/charge-actions.tsx:39`
- **Descrição:** `navigator.clipboard.writeText(qrCode).then(...)` sem `.catch`. Sem permissão (alguns WebViews ou iOS antigos), gera uma rejeição não tratada no console e não mostra nada. A troca de rótulo para "Código copiado!" também não é anunciada. Em `members-client.tsx:33,113` isso já é tratado com try/catch e mensagem.
- **Recomendação:** `try/catch` com uma mensagem orientando a seleção manual, e exibir o código num `<input readOnly>` selecionável.
- **Status:** COMPROVADO

### FE-018 — Rascunho de IA sobrescreve o título e o texto digitados sem confirmar
- **Categoria:** Perda de dados / IA consultiva
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/(app)/comunicados/content-form.tsx:63-64`
- **Descrição:** `onDraft` faz `setTitle(d.title); setBody(d.body)` direto. O que a pessoa já havia escrito no formulário se perde sem possibilidade de desfazer. Na cifra (`ChordAiPanel`), há prévia e botão explícito "Usar esta cifra", o que é o padrão correto.
- **Recomendação:** mostrar o rascunho numa prévia com "Usar no formulário", ou pedir confirmação quando houver texto.
- **Status:** COMPROVADO

### FE-019 — Categoria da notificação exibida como identificador interno
- **Categoria:** Conteúdo / UX
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/(app)/notificacoes/page.tsx:31`
- **Descrição:** `{n.category}` mostra o identificador cru ("escala", "contribuicao", "repertorio", sem acento). Já existe `NOTIFICATION_CATEGORY_LABEL[c].title` em `modules/notifications/preferences.ts`.
- **Recomendação:** usar o rótulo, com o identificador cru apenas como fallback.
- **Status:** COMPROVADO

### FE-020 — Landmarks e nomes acessíveis repetidos
- **Categoria:** Acessibilidade
- **Severidade:** LOW
- **Arquivo:linha:** `src/app/(stage)/layout.tsx:9` e `palco/[versionId]/page.tsx:35` (sem `<main>`). `src/components/marketing/legal-page.tsx:13` (`<main>` sem `id`/skip link). Nomes repetidos: `agenda/[eventId]/rsvp-buttons.tsx:14` (`aria-label="Sua presença"` em todas as sessões), botões "Remover" sem contexto em `disponibilidade/availability-form.tsx:54`, `celulas/[cellId]/page.tsx:37`, `setlist-panel.tsx:40`, `familias/families-client.tsx:27`, e `confirmMessage="Confirmar?"` genérico em `celulas/cells-client.tsx:55`.
- **Recomendação:** `<main>` no Palco, `aria-label` com o nome do item ("Remover Fulano", "Sua presença no Ensaio") e mensagens de confirmação específicas.
- **Status:** COMPROVADO

### FE-021 — `ChordSheet`: `aria-label` em `<span>` sem papel
- **Categoria:** Acessibilidade
- **Severidade:** INFO
- **Arquivo:linha:** `src/components/music/chord-sheet.tsx:23`
- **Descrição:** `aria-label` em elemento genérico é proibido pelo ARIA 1.2 e costuma ser ignorado. A leitura alterna acorde e sílaba ("G Gran de é o D Se nhor").
- **Recomendação:** acordes em `<span aria-hidden>` mais uma versão de texto corrido em `sr-only` por linha, ou aceitar e documentar a limitação.
- **Status:** COMPROVADO

### FE-022 — Pequenas inconsistências de estado em painéis
- **Categoria:** Interação
- **Severidade:** INFO
- **Arquivo:linha:** `src/app/(app)/agenda/[eventId]/setlist-panel.tsx:48` (`setChoice("")` antes do resultado: em erro, a música selecionada se perde). `src/components/ai/ai-schedule-panel.tsx:61` (`key={index}` numa lista com remoção; os valores são controlados, mas o foco pode pular).
- **Status:** COMPROVADO

### FE-023 — `useSearchParams` sem `Suspense` em `KeySelect`
- **Categoria:** Renderização
- **Severidade:** INFO
- **Arquivo:linha:** `src/components/music/key-select.tsx:9` (usado em `/palco/[id]` e `/repertorio/[songId]`)
- **Descrição:** hoje não há problema, porque todas as rotas são dinâmicas (`connection()` no layout raiz). Se alguma rota passar a ser estática ou pré-renderizada, o build falha com "useSearchParams() should be wrapped in a suspense boundary".
- **Recomendação:** passar `tom` e `t` por props (a página já os conhece) ou envolver em `<Suspense>`.
- **Status:** COMPROVADO (risco latente)

### FE-024 — Ilustração da landing usa cifras de exemplo
- **Categoria:** Conteúdo / Regra do projeto
- **Severidade:** INFO
- **Arquivo:linha:** `src/components/marketing/landing-previews.tsx:82,89`
- **Descrição:** `StagePreview` mostra "Tom: G" e os acordes "G, D/F#, Em, C, G, D". Está marcada como ilustração (`aria-hidden`, `figcaption`) e não exibe nomes, eventos nem números da igreja. Fica como zona cinzenta da regra "sem dados fictícios"; entendemos que é aceitável porque não simula dado de uma igreja.
- **Status:** COMPROVADO

### FE-025 — `new URL(source.url)` durante o render do formulário de música
- **Categoria:** Renderização / Robustez
- **Severidade:** INFO
- **Arquivo:linha:** `src/app/(app)/repertorio/song-form.tsx:99`
- **Descrição:** se `source.url` vier malformada (é preenchida a partir do resultado do buscador), `new URL` lança no render. Sem `error.tsx` (FE-001), a página inteira cai.
- **Recomendação:** `try/catch` (como em `referenceLink` de `[songId]/page.tsx:32-42`).
- **Status:** HIPÓTESE (depende de o servidor devolver uma URL inválida)

### FE-026 — Famílias: o menu esconde uma página que a pessoa pode abrir
- **Categoria:** Navegação / Permissões
- **Severidade:** INFO
- **Arquivo:linha:** `src/components/layout/navigation.ts:68` vs `src/app/(app)/familias/page.tsx:19`
- **Descrição:** o menu exige `family.view`, mas a página também abre para quem tem uma família visível (RLS), mostrando "Os dados da sua família.". O membro comum com família cadastrada só chega lá pela URL. Não há falha de segurança (a página protege), só uma inconsistência de descoberta.
- **Status:** COMPROVADO

---

## 5. Contraste dos tokens (WCAG 2.x, calculado)

| Primeiro plano | sobre `fundo` #0f1420 | sobre `superficie` #171f33 | sobre `superficie-2` #1f2a44 |
|---|---|---|---|
| `texto` #f4efe6 | 16,07 | 14,32 | 12,45 |
| `texto-2` #a9b3c9 | 8,74 | 7,79 | 6,77 |
| `ambar` #f5a524 | 9,02 | 8,04 | 6,99 |
| `ambar-claro` #ffc96b | 12,11 | 10,79 | 9,38 |
| `ambar-escuro` #d98c0a | 6,75 | 6,02 | 5,23 |
| `sucesso` #3cc9a8 | 8,86 | 7,90 | 6,87 |
| `perigo` #f27885 | 6,84 | 6,09 | 5,30 |
| `borda` #5f7098 (não textual) | 3,73 | 3,33 | **2,89** |
| `linha` #2b3856 (não textual) | **1,58** | **1,41** | **1,22** |

Outros pares: `sobre-ambar`/`ambar` 9,09. `sobre-ambar`/`ambar-claro` 12,21. `fundo`/`ambar` (botões `text-fundo`) ≈9,0. `fundo`/`perigo` (botão danger) 6,84. Palco: `palco-txt`/`palco` 17,25, `palco-acorde` 12,79, `palco-mudo` 10,20.

**Conclusão:** todo o texto passa AA (≥4,5) e AAA em quase todos os pares. Opacidades como `text-texto-2/80` (cabeçalhos de grupo do menu) e `placeholder:text-texto-2/70` reduzem a razão, mas ainda ficam acima de ~5:1 e ~4,6:1 sobre `fundo` (estimado). As falhas são não textuais: `linha` usada como borda de campo, e `borda` sobre `superficie-2` (FE-006). `linha` como divisor decorativo é aceitável.

---

## 6. Verificado e OK

- **Links:** todos os destinos internos extraídos (`/login`, `/cadastro`, `/dashboard`, `/selecionar-igreja`, `/agenda/…`, `/repertorio/…`, `/palco/…`, `/biblia/…`, `/contribuir/…`, `/financeiro(/exportar)`, `/configuracoes`, `/mfa(/configurar)`, `/privacidade`, `/termos`, `/api/me/export`, `/api/payments/mercadopago/connect`) existem. Os ícones e o manifest referenciados existem em `public/`.
- **Navegação × permissões:** `buildNavigation` usa as mesmas regras das páginas (`canSeeAvailability`, `family.view`, `visitor.manage`, `member.invite`, `finance.manage`), e as páginas repetem a verificação com `notFound()`. Nenhum item do menu leva a um 404 de permissão (exceto a inconsistência inversa do FE-026).
- **Menu móvel:** `<dialog>` nativo (Esc fecha, foco preso, `aria-labelledby`, `aria-haspopup`/`aria-controls`), fecha ao trocar de rota e ao clicar no fundo, animação respeita `prefers-reduced-motion`, `aria-current="page"` nos itens ativos, selo de não lidas com texto `sr-only`.
- **Skip link** no app e na landing. `lang="pt-BR"`. `:focus-visible` global com contorno âmbar-claro (12,11:1). Bloco global de `prefers-reduced-motion`.
- **Envio duplo:** todos os botões de envio ficam desabilitados com `useTransition` e trocam de rótulo ("Salvando…"). O `ActionForm` usa `noValidate` com mensagens do servidor por campo.
- **Formulários de autenticação:** RHF + zod, `aria-invalid` + `aria-describedby` corretos (`name` vindo de `register`), campo de senha com botão mostrar/ocultar acessível (`aria-pressed`, `aria-controls`), cadastro com alvo de toque do cartão inteiro.
- **Hidratação:** os formatadores do servidor recebem o fuso da igreja. `AttendancePanel` recebe `timeZone` explicitamente (comentado no código). `DateBadge` usa fuso explícito. Não há `Math.random`/`Date.now` em render de cliente (exceto FE-011, células). O acesso a `window`/`navigator` fica só em efeitos ou manipuladores.
- **Chaves de lista** estáveis (IDs do banco) em todas as listas de dados. Índices só em listas estáticas ou de IA sem reordenação.
- **XSS na UI:** comunicados e pedidos renderizados como texto (`whitespace-pre-wrap`). `ChordSheet` só renderiza texto. `dangerouslySetInnerHTML` só para JSON-LD serializado. QR em SVG gerado sem HTML bruto.
- **Estados vazios:** `EmptyState` presente em todas as listas (agenda, painel, repertório, ministérios, células, famílias, visitantes, membros, contribuições, financeiro, notificações, oração, disponibilidade), com texto diferente conforme o papel.
- **Erro de serviço externo** tratado na própria página na Bíblia (`role="alert"` + "Tentar de novo").
- **IA consultiva na UI:** todas as saídas de IA trazem `AiNote`, exigem ação humana ("Usar este repertório", "Aceitar como rascunho", "Usar esta cifra") e mostram violações da validação determinística (exceção: FE-018).
- **Sem emoji como ícone** (busca por faixas U+1F300–1FAFF e U+2600–27BF sem resultados). Ícones `lucide-react` com `aria-hidden`. As setas ↑/↓ do setlist têm `aria-label`.
- **Sem dados fictícios** na área autenticada. A landing usa ilustrações sem números ("—") e legenda explícita.
- **Tabelas** (financeiro) com `<caption>` `sr-only`, `scope="col"` e `scope="row"`.
- **SEO/robots:** `robots.ts` libera o site e bloqueia `/api/`. `sitemap.ts` lista só `/`, `/privacidade` e `/termos`. Os grupos privados declaram `noindex`.
- **Responsividade:** layout mobile-first, `min-w-0` e `truncate` nos itens flexíveis, `overflow-x-clip` na landing, `safe-area-inset-bottom` nas barras fixas, `pb-[calc(5rem+…)]` compensando a barra inferior, conteúdo limitado a `max-w-5xl`. Não foi encontrado nenhum elemento de largura fixa maior que 320px fora de contêiner com rolagem (o `w-64` do estorno fica dentro de `<details>` em linha `flex-wrap`).

---

## 7. Limitações

- Não houve renderização real (build e `next dev` proibidos, ambiente sem variáveis). Os achados de comportamento em tempo de execução (FE-002, FE-008, FE-016, FE-025) foram inferidos do código. O FE-002 tem alta confiança pela ordem padrão `touchstart`→`click`.
- Não foram medidos LCP/INP nem erros reais de console. Contraste de texto sobre gradientes (`brilho-ambar`) e sobre transparências (`bg-fundo/90`) foi estimado pelos tokens base.
