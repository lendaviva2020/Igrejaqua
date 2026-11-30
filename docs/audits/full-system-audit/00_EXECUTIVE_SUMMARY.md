# 00 — Resumo executivo da auditoria completa do IGREJAQUA

- Data: 2026-11-30.
- Commit auditado: `339969f`.
- Branch dos relatórios: `audit/full-system-assessment`.
- Modo: somente leitura. Nenhum arquivo do sistema, migration, configuração ou dado de produção foi alterado (`git status` limpo exceto estes relatórios). Testes dinâmicos de ataque rodaram só em bancos Postgres locais descartáveis, já apagados.
- Equipe: 8 agentes em paralelo — segurança (02), banco (03), qualidade de código (04/10), frontend (05), backend (06), arquitetura e regras de negócio (01/07), testes (08), performance e red team (09) — e o orquestrador (11 dependências, verificação cruzada, 12 registro e 13 roadmap).

## Respostas

### 1. Qual é o estado real do IGREJAQUA?
É um produto funcional e bem construído na base:
- O isolamento entre igrejas está correto e testado. RLS está ligada nas 52 tabelas, produção bate com as migrations (1.383 objetos comparados) e não há acesso anônimo.
- Typecheck, lint, 377 testes unitários, build, testes SQL e 310 testes E2E públicos passam.
- Não há `any`, TODO nem dependência vulnerável.

Mas ainda não está pronto para receber igrejas de terceiros com segurança. Há duas falhas de segurança altas comprovadas: escalada de privilégio dentro de uma igreja e MFA só na camada do Next. Há também um bug de valor em dinheiro (Pix), uma negação de serviço no importador e funcionalidades que parecem prontas mas não operam em produção (e-mail e push nunca são enviados). Não existe CI.

### 2. Quantos problemas foram encontrados?
- **172 achados brutos** pelos 8 agentes.
- Depois de agrupar duplicados: **47 itens consolidados de severidade HIGH ou MEDIUM**, mais **118 LOW/INFO** listados no anexo do registro 12.

### 3. Por severidade
| Severidade | Consolidados | Brutos |
|---|---|---|
| CRITICAL | **0** | 0 |
| HIGH | **11** | 10 |
| MEDIUM | **36** | 44 |
| LOW | — | 78 |
| INFO | — | 40 |

### 4. Existem vulnerabilidades exploráveis?
Sim, comprovadas e reproduzidas, todas por quem já tem conta. Nenhuma é explorável por anônimo.
- **IQ-001 (HIGH):** quem só gerencia integrantes de um ministério passa a ter as permissões de um coordenador.
- **IQ-002 (HIGH):** com a senha do administrador, sem o segundo fator, dá para alterar chave Pix, papéis e financeiro chamando o banco direto. Comprovado no banco; o passo com token real não foi executado.
- **IQ-004 (HIGH):** negação de serviço no importador de músicas, por regex quadrática e timeout que não é total.
- **IQ-011 (MEDIUM):** redirecionamento aberto no login.
- **MEDIUM:** abuso de cota de IA, limites de taxa contornáveis pelo banco e falsificação do resultado "validado" da IA.

### 5. Existem problemas de isolamento entre igrejas?
**Não foram encontrados.** Dois agentes tentaram ativamente ler e alterar dados de outra igreja e falharam:
- membro da igreja A contra a igreja B;
- RPCs com `p_church`;
- manipulação de IDs.

Os testes SQL cobrem isso nos dois modos de privilégio. Ressalva: o helper desses testes aceita qualquer erro como "negado" (IQ-010). Antes de confiar 100% na suíte, ele precisa ser corrigido.

### 6. Existem dados expostos?
- Nenhum segredo no bundle do cliente.
- Nenhuma tabela legível sem login.
- Nenhum vazamento entre igrejas.

Pontos dentro da mesma igreja:
- A chave Pix completa é legível por todo membro. É intencional, porque o QR exibe a chave, mas está registrado como SEC-013.
- Todo membro ativo vê todos os vínculos da igreja (DB-023).
- A exportação LGPD pode sair incompleta sem avisar (IQ-026).

### 7. Quanto código morto?
Pouco:
- **7 itens com confiança alta**, cerca de 20 linhas, 15 tipos sem uso e 1 devDependency (`@electric-sql/pglite`). Entre eles está o Server Action `acceptInvitationAction`, que não é usado.
- **2 itens com confiança média**.
- Nenhum arquivo, rota ou componente inteiro órfão.

Detalhes no relatório 10.

### 8. Quais módulos estão incompletos?
- **Eventos:** só criar; não há editar, remarcar, cancelar nem concluir (IQ-006).
- **Ensaios:** existem só como tipo de evento (IQ-033).
- **Notificações externas:** e-mail e push estão implementados, mas nunca agendados (IQ-012).
- **Repertório:**
  - sem edição de metadados, exclusão ou múltiplas versões (ARCH-014);
  - política de rodízio sem tela (IQ-031).
- **Visitantes:** sem conversão em membro e com consentimento presumido (IQ-036).
- **Auditoria:** gravada mas sem tela (ARCH-018).
- **Contribuições:** cobranças Pix nunca expiram (IQ-032).

### 9. Quais funcionalidades não funcionam?
- Envio de **e-mail e push**: nenhum agendador em produção.
- **Repertório automático por IA**: o job nunca roda.
- **Pausar no Modo Palco** em celular e tablet.
- **Contribuição com "Outro valor" digitado com ponto**: gera valor cem vezes maior.
- **"Minhas próximas escalas"** no painel: sai fora de ordem e corta itens arbitrários.
- **Reescalar** a mesma pessoa e função depois de cancelar.
- Qualquer erro de servidor mostra a tela padrão do Next, em inglês e sem menu.

### 10. Quais testes falharam?
**Nenhum dos executados falhou.**

| Comando | Resultado |
|---|---|
| typecheck | 0 erros |
| lint | 0 avisos |
| `npm test` | 377/377 |
| build | 38/38 páginas |
| testes SQL nos dois modos | passaram |
| E2E pública | 310 passaram, 10 pulados de propósito |

**Não executados:**
- **E2E autenticada:** exige a pilha local e um arquivo de ambiente bloqueado por um hook de segurança, e o setup dela é destrutivo.
- **Cobertura de código:** o provider de cobertura não está instalado e não foi instalado.

Fragilidades da suíte que passa:
- IQ-010: negações que podem passar pelo motivo errado.
- IQ-044: E2E de webhook e cron que aceitam 401 ou 503.
- IQ-009: webhook de pagamento sem teste.
- IQ-045: Server Actions sem teste direto.

### 11. Quais riscos impedem uma publicação segura?
1. **IQ-001:** escalada de privilégio dentro da igreja.
2. **IQ-002:** MFA contornável pelo banco.
3. **IQ-003:** valor errado em cobranças Pix.
4. **IQ-004:** negação de serviço no importador.
5. **IQ-007:** ausência de CI com push direto na `main`.
6. **IQ-012:** notificações externas que não existem em produção.

A IQ-012 não é risco de segurança, mas é promessa de produto não cumprida.

### 12. Qual a ordem correta de correção?
Detalhada no roadmap 13:
1. Corrigir o helper de testes de negação (IQ-010).
2. **P0:** IQ-001, IQ-002, IQ-003, IQ-004 e IQ-011.
3. **P1:**
   - CI (IQ-007);
   - agendamentos (IQ-012);
   - telas de erro (IQ-005);
   - Palco (IQ-008);
   - integridade da IA (IQ-013, IQ-014);
   - limites no banco (IQ-015);
   - direitos em `create_song` (IQ-017);
   - igreja suspensa (IQ-019);
   - grants por coluna (IQ-021);
   - LGPD (IQ-026, IQ-036);
   - testes do webhook (IQ-009).
4. **P2:** funcionalidades incompletas, como o ciclo de vida de eventos.
5. **P3:** performance e tipos gerados.
6. **P4:** limpeza.

## Checklist de aprovação da auditoria

| Critério | Situação |
|---|---|
| Todos os módulos e rotas inventariados | ✅ 01 (23 módulos, 36 páginas, 11 rotas de API, 96 Server Actions) e 05 |
| Todas as tabelas e políticas RLS examinadas | ✅ 03 (52 tabelas, comparação com produção) e 02 |
| Autorização multi-tenant verificada | ✅ 02 e 09, com ataques reproduzidos em banco local |
| Código morto analisado com referências cruzadas | ✅ 10 (com falsos positivos descartados) |
| Build, typecheck e testes executados | ✅ 08 (E2E autenticada e cobertura NÃO executadas, com motivo) |
| Vulnerabilidades com evidência e reprodução | ✅ 02, 06 e 09; os HIGH foram reverificados pelo orquestrador |
| Falsos positivos revisados | ✅ 12, seções "divergências" e "falsos positivos" |
| Achados priorizados por risco | ✅ 12 |
| Nenhum arquivo alterado na fase de auditoria | ✅ só arquivos em `docs/audits/full-system-audit/` foram criados |
| Roadmap de correção entregue | ✅ 13 |

## Limitações desta auditoria
- **E2E autenticada não executada.** O frontend foi analisado estaticamente, sem navegador logado.
- **Ataques ao banco feitos em Postgres 16 local.** Produção roda Postgres 17; schema e políticas foram comparados com produção e batem.
- **Configuração do Supabase Auth não lida pelo painel:** rate limits e confirmação de e-mail ficaram de fora. A proteção contra senhas vazadas aparece desligada nos advisors (DB-016).
- **Nenhum teste contra produção com dados reais**, como exige a regra da auditoria.
