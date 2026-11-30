# Smart Song Finder & Chord Library — relatório de implementação

Data: 2026-11-30. Sem API paga. Tudo integrado ao banco, à RLS e às telas existentes.

## 1. Auditoria inicial (Gate 0)

| Item pedido | Já existia | Decisão |
|---|---|---|
| `songs`, `song_versions` (tom, BPM, compasso, capo, ChordPro) | sim | reaproveitado; acrescentados álbum, origem e direitos |
| Tom por apresentação sem mudar o original | sim (`event_setlist.target_key`) | mantido |
| Importação YouTube/Spotify/links + colagem | sim (funções soltas em `import-actions.ts`) | reorganizado em adaptadores; arquivo antigo removido |
| Anti-SSRF (DNS no momento da conexão, redirecionamentos, 1,5 MB, 8 s) | sim (`import/safe-fetch.ts`, `address-guard.ts`) | mantido e usado por todos os adaptadores |
| Parser ChordPro + transposição | sim | ampliados (seções entre colchetes, metadados, validação sem destruir) |
| Modo Palco (tamanho, transposição, tela ligada) | sim | + rolagem automática, velocidade, tela cheia, tom direto |
| Biblioteca aberta (1.214 hinos de domínio público/licença livre) | sim | usada na busca interna antes de fontes externas |
| `song_licenses` | não | modelado como `songs.content_origin` + `song_sources.permission_status` (uma licença por fonte, sem tabela vazia) |

## 2. Arquitetura

```
Buscador (song-finder.tsx)            Revisão (song-form.tsx)           Banco
  Link ─► finder-actions.findSongByLink ─► preenche, prévia + avisos ─► create_song(..., p_rights_confirmed)
  Nome ─► finder-actions.searchSongs      ↑ Cifra com IA (opcional)        ├─ songs (origem, direitos)
  Colar ─► extract (no navegador)         └ "Confirmar e salvar"          ├─ song_versions
                                                                           └─ song_sources (fonte, permissão)
finder-actions: detectSource → biblioteca interna (duplicidade + Biblioteca aberta) → adaptador → song_imports (log)
```

Adaptadores (`src/modules/repertoire/sources/adapters.ts`): `canHandle · identify · retrieveAuthorizedContent · normalize`.

| Fonte | Identifica | Importa cifra | Como |
|---|---|---|---|
| YouTube | título, canal | não (vídeo não tem cifra) | oEmbed oficial |
| Spotify | música, artista | não (áudio) | meta tags da página pública; oEmbed de reserva |
| Cifra Club | artista e música **pelo endereço** | **não** — sem meio autorizado; nada é baixado | slug `/artista/musica/`; orienta abrir a página e colar |
| Letras.mus.br | idem | não | idem |
| Página genérica | título/artista da página | sim, quando o site permite leitura (conteúdo fica como "fornecido pela igreja") | leitura segura; recusa do site → colagem |
| Colagem manual | título/artista/tom no texto | sim (feita pela igreja) | conversão local no navegador |
| Biblioteca aberta | — | sim (domínio público/licença livre) | catálogo do servidor |

Não há bypass de CAPTCHA, anti-robô, login ou paywall, nem proxy.

## 3. Banco (migration `20261130000200_song_finder.sql`, aplicada em produção)

- `songs`: `album`, `content_origin` (own · licensed · authorized · user_provided · public_domain), `rights_confirmed_by/at`, `redistribution_allowed` (só own/public_domain).
- Gatilho de inserção: música nova que não é de domínio público exige a declaração de direitos.
- `song_sources`, `song_imports` (sem conteúdo), `song_favorites`, `song_collections`, `song_collection_items`.
- `create_song` estendida com parâmetros opcionais (chamadas antigas continuam válidas).

RLS: fontes legíveis por quem lê a música; importações — só a própria pessoa e a administração; registrar exige `manage_repertoire`; favoritos só os próprios; coleções — membros leem, `manage_repertoire` escreve. `church_id` nunca vem do cliente: as ações usam a igreja da sessão.

## 4. Direitos autorais

Classificação por música (origem) e por fonte (permissão). Toda música que não é de domínio público só é salva com "Confirmo que a igreja tem direito de usar esta letra e cifra". Nada é compartilhado entre igrejas. A "Cifra com IA" nunca é fonte de letra (conferência palavra por palavra).

## 5. Gates e evidências

| Gate | Evidência |
|---|---|
| 0 Auditoria | seção 1 |
| 1 Modelagem | `supabase/tests/170_song_finder.sql` (cadastro com/sem direitos, compasso, https, redistribuição, importações, favoritos, coleções, isolamento entre igrejas) — passa nos dois modos de privilégio |
| 2 Adaptadores | `tests/unit/song-sources.test.ts` (detecção de YouTube/Spotify/Cifra Club/Letras/genérica, links inválidos e maliciosos, slug, comparação) |
| 3 Parser e transpositor | `tests/unit/transposition-exhaustive.test.ts` (12 raízes × 2 grafias × 22 qualidades × 23 deslocamentos; inversões; seções `[Verso]`; validação sem destruir) |
| 4 Fluxo | `CreateSongSchema` exige `rightsConfirmed: true` (testes em `security-helpers` e `song-import`); `tests/stack/song-import.spec.ts` atualizado |
| 5 Biblioteca e visualizador | `tests/unit/library-filter.test.ts`; Palco com rolagem/tela cheia |
| 6 Integração | setlist já usa `song_version` + `target_key` (sem duplicar música) |
| 7 Segurança | anti-SSRF existente + testes; RLS coberta pelo teste "todas as tabelas com RLS" |
| 8 Homologação | `npm run check` (377 testes), `npm run build`, testes SQL nos dois modos |

## 6. Limitações reais

- Cifra Club e Letras não oferecem meio autorizado de importação: a cifra entra por colagem da igreja.
- Identificar pelo endereço perde acentos e hífens ("Ressuscita Me"); a pessoa corrige na revisão, e a comparação ignora essas diferenças.
- YouTube e Spotify não fornecem tom, BPM nem cifra.
- Os testes ponta a ponta (`tests/stack`) foram atualizados, mas não executados nesta sessão: o plugin instalado bloqueia a leitura do arquivo de ambiente da pilha local.
