/**
 * Matemática do tour 3D da landing (components/marketing/platform-tour.tsx).
 *
 * A seção do tour é alta e contém um painel "sticky". O progresso (0 a 1) mede quanto da altura
 * rolável da seção já passou enquanto o painel fica fixo. Funções puras, sem DOM, para serem
 * testadas em `tests/unit/tour-progress.test.ts`.
 */

/** Restringe `valor` ao intervalo [minimo, maximo]. Valores não finitos viram `minimo`. */
export function limitar(valor: number, minimo: number, maximo: number): number {
  if (!Number.isFinite(valor)) return minimo;
  return Math.min(maximo, Math.max(minimo, valor));
}

export interface MedidasDoTour {
  /** `getBoundingClientRect().top` da seção alta (relativo à janela). */
  topoDaSecao: number;
  /** Valor de `top` do painel fixo (px), isto é, a altura do cabeçalho que o cobre. */
  topoFixo: number;
  /** Altura total da seção alta (px). */
  alturaDaSecao: number;
  /** Altura do painel fixo (px). */
  alturaDoPainel: number;
}

/** Distância, em px, que a página rola enquanto o painel permanece fixo. */
export function percursoFixo({ alturaDaSecao, alturaDoPainel }: Pick<MedidasDoTour, "alturaDaSecao" | "alturaDoPainel">): number {
  const percurso = alturaDaSecao - alturaDoPainel;
  return Number.isFinite(percurso) && percurso > 0 ? percurso : 0;
}

/** Progresso do tour: 0 antes de o painel fixar, 1 quando ele termina de rolar. */
export function calcularProgresso(medidas: MedidasDoTour): number {
  const percurso = percursoFixo(medidas);
  if (percurso === 0) return 0;
  return limitar((medidas.topoFixo - medidas.topoDaSecao) / percurso, 0, 1);
}

/** Índice (0 a total-1) da camada em destaque para um progresso dado: o percurso é dividido em partes iguais. */
export function indiceDaCamada(progresso: number, total: number): number {
  if (!Number.isInteger(total) || total <= 0) return 0;
  return Math.min(total - 1, Math.floor(limitar(progresso, 0, 1) * total));
}

export interface AlvoDeRolagem {
  /** Posição absoluta da seção na página: `getBoundingClientRect().top + window.scrollY`. */
  topoAbsolutoDaSecao: number;
  topoFixo: number;
  alturaDaSecao: number;
  alturaDoPainel: number;
}

/** `scrollY` que deixa o centro do trecho da camada `indice` no meio da tela (para os botões do tour). */
export function posicaoDaCamada(indice: number, total: number, medidas: AlvoDeRolagem): number {
  const percurso = percursoFixo(medidas);
  const inicioDoPainelFixo = medidas.topoAbsolutoDaSecao - medidas.topoFixo;
  if (!Number.isInteger(total) || total <= 0) return inicioDoPainelFixo;
  const alvo = limitar(indice, 0, total - 1);
  return inicioDoPainelFixo + percurso * ((alvo + 0.5) / total);
}
