import { describe, expect, it } from "vitest";
import { calcularProgresso, indiceDaCamada, limitar, percursoFixo, posicaoDaCamada } from "@/lib/marketing/tour-progress";

const BASE = { topoFixo: 72, alturaDaSecao: 2000, alturaDoPainel: 700 };

describe("tour 3D: progresso de rolagem", () => {
  it("limita valores e trata não finitos como o mínimo", () => {
    expect(limitar(5, 0, 1)).toBe(1);
    expect(limitar(-5, 0, 1)).toBe(0);
    expect(limitar(0.4, 0, 1)).toBe(0.4);
    expect(limitar(Number.NaN, 0, 1)).toBe(0);
    expect(limitar(Number.POSITIVE_INFINITY, 0, 1)).toBe(0);
  });

  it("o percurso é a altura da seção menos a do painel, nunca negativo", () => {
    expect(percursoFixo(BASE)).toBe(1300);
    expect(percursoFixo({ alturaDaSecao: 500, alturaDoPainel: 700 })).toBe(0);
    expect(percursoFixo({ alturaDaSecao: Number.NaN, alturaDoPainel: 700 })).toBe(0);
  });

  it("é 0 antes de o painel fixar e 1 depois de ele terminar", () => {
    expect(calcularProgresso({ ...BASE, topoDaSecao: 600 })).toBe(0);
    expect(calcularProgresso({ ...BASE, topoDaSecao: 72 })).toBe(0);
    expect(calcularProgresso({ ...BASE, topoDaSecao: 72 - 1300 })).toBe(1);
    expect(calcularProgresso({ ...BASE, topoDaSecao: -9000 })).toBe(1);
  });

  it("é proporcional no meio do percurso", () => {
    expect(calcularProgresso({ ...BASE, topoDaSecao: 72 - 650 })).toBeCloseTo(0.5, 10);
  });

  it("não divide por zero quando a seção não é mais alta que o painel", () => {
    expect(calcularProgresso({ topoDaSecao: -100, topoFixo: 72, alturaDaSecao: 600, alturaDoPainel: 700 })).toBe(0);
  });

  it("divide o percurso em partes iguais entre as camadas", () => {
    const indices = [0, 0.24, 0.25, 0.49, 0.5, 0.74, 0.75, 0.99, 1].map((p) => indiceDaCamada(p, 4));
    expect(indices).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 3]);
  });

  it("indiceDaCamada é seguro com entradas inválidas", () => {
    expect(indiceDaCamada(0.5, 0)).toBe(0);
    expect(indiceDaCamada(0.5, -3)).toBe(0);
    expect(indiceDaCamada(0.5, 2.5)).toBe(0);
    expect(indiceDaCamada(Number.NaN, 4)).toBe(0);
    expect(indiceDaCamada(7, 4)).toBe(3);
    expect(indiceDaCamada(-7, 4)).toBe(0);
  });

  it("posicaoDaCamada rola até o centro do trecho de cada camada e volta ao mesmo índice", () => {
    const medidas = { topoAbsolutoDaSecao: 1000, ...BASE };
    for (let i = 0; i < 4; i += 1) {
      const scrollY = posicaoDaCamada(i, 4, medidas);
      const topoDaSecao = medidas.topoAbsolutoDaSecao - scrollY;
      const progresso = calcularProgresso({ ...BASE, topoDaSecao });
      expect(progresso).toBeCloseTo((i + 0.5) / 4, 10);
      expect(indiceDaCamada(progresso, 4)).toBe(i);
    }
  });

  it("posicaoDaCamada limita índices fora do intervalo e total inválido", () => {
    const medidas = { topoAbsolutoDaSecao: 1000, ...BASE };
    expect(posicaoDaCamada(-2, 4, medidas)).toBe(posicaoDaCamada(0, 4, medidas));
    expect(posicaoDaCamada(99, 4, medidas)).toBe(posicaoDaCamada(3, 4, medidas));
    expect(posicaoDaCamada(1, 0, medidas)).toBe(1000 - 72);
  });
});
