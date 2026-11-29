"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { CAMADAS_DA_PLATAFORMA, PilhaDaPlataforma } from "@/components/marketing/platform-stack";
import { calcularProgresso, indiceDaCamada, posicaoDaCamada } from "@/lib/marketing/tour-progress";
import { cn } from "@/lib/utils/cn";

const CONSULTA_MOVIMENTO_REDUZIDO = "(prefers-reduced-motion: reduce)";
const TOTAL_DE_CAMADAS = CAMADAS_DA_PLATAFORMA.length;

function assinarMovimentoReduzido(aoMudar: () => void): () => void {
  const consulta = window.matchMedia(CONSULTA_MOVIMENTO_REDUZIDO);
  consulta.addEventListener("change", aoMudar);
  return () => consulta.removeEventListener("change", aoMudar);
}
const lerMovimentoReduzido = (): boolean => window.matchMedia(CONSULTA_MOVIMENTO_REDUZIDO).matches;
/** No servidor assume movimento normal; o cliente corrige logo após hidratar (sem aviso de hidratação). */
const lerMovimentoReduzidoNoServidor = (): boolean => false;

/**
 * Tour da plataforma: um painel fixo ("sticky") dentro de uma seção alta. A rolagem da página abre a
 * pilha 3D camada por camada e destaca o texto correspondente.
 *
 * Desempenho: o progresso vai direto para a variável CSS `--p` (sem re-render por quadro); o React só
 * atualiza quando a camada em destaque muda. Os ouvintes de rolagem existem somente enquanto a seção
 * está perto da tela. Com "reduzir movimento", a seção vira uma página comum (ver `.tour3d` em
 * globals.css) e nenhum ouvinte é criado.
 */
export function PlatformTour(): ReactElement {
  const secaoRef = useRef<HTMLElement>(null);
  const painelRef = useRef<HTMLDivElement>(null);
  const [indiceAtivo, setIndiceAtivo] = useState(0);
  const movimentoReduzido = useSyncExternalStore(assinarMovimentoReduzido, lerMovimentoReduzido, lerMovimentoReduzidoNoServidor);

  useEffect(() => {
    const secao = secaoRef.current;
    const painel = painelRef.current;
    if (secao === null || painel === null) return undefined;
    if (movimentoReduzido) {
      secao.style.removeProperty("--p");
      return undefined;
    }

    let quadro = 0;
    const atualizar = (): void => {
      quadro = 0;
      const topoFixo = Number.parseFloat(window.getComputedStyle(painel).top) || 0;
      const progresso = calcularProgresso({
        topoDaSecao: secao.getBoundingClientRect().top,
        topoFixo,
        alturaDaSecao: secao.offsetHeight,
        alturaDoPainel: painel.offsetHeight,
      });
      secao.style.setProperty("--p", progresso.toFixed(4));
      setIndiceAtivo(indiceDaCamada(progresso, TOTAL_DE_CAMADAS));
    };
    const agendar = (): void => {
      if (quadro === 0) quadro = window.requestAnimationFrame(atualizar);
    };
    const ligar = (): void => {
      window.addEventListener("scroll", agendar, { passive: true });
      window.addEventListener("resize", agendar);
      agendar();
    };
    const desligar = (): void => {
      window.removeEventListener("scroll", agendar);
      window.removeEventListener("resize", agendar);
      if (quadro !== 0) {
        window.cancelAnimationFrame(quadro);
        quadro = 0;
      }
    };

    const observador = new IntersectionObserver(
      (entradas) => {
        for (const entrada of entradas) {
          if (entrada.isIntersecting) ligar();
          else desligar();
        }
      },
      { rootMargin: "200px 0px" },
    );
    observador.observe(secao);
    return () => {
      observador.disconnect();
      desligar();
    };
  }, [movimentoReduzido]);

  const irParaCamada = useCallback((indice: number): void => {
    const secao = secaoRef.current;
    const painel = painelRef.current;
    if (secao === null || painel === null) return;
    const topo = posicaoDaCamada(indice, TOTAL_DE_CAMADAS, {
      topoAbsolutoDaSecao: secao.getBoundingClientRect().top + window.scrollY,
      topoFixo: Number.parseFloat(window.getComputedStyle(painel).top) || 0,
      alturaDaSecao: secao.offsetHeight,
      alturaDoPainel: painel.offsetHeight,
    });
    window.scrollTo({ top: topo, behavior: "smooth" });
  }, []);

  const cabecalhoDaCamada = (camada: (typeof CAMADAS_DA_PLATAFORMA)[number], ativa: boolean): ReactElement => (
    <>
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors duration-300", ativa ? "bg-ambar text-sobre-ambar" : "bg-superficie-2 text-ambar-claro")}>
        <camada.Icone size={18} strokeWidth={1.7} aria-hidden="true" />
      </span>
      <span className={cn("font-display text-[16px] font-bold transition-colors duration-300 sm:text-[17px]", ativa ? "text-texto" : "text-texto-2")}>{camada.titulo}</span>
    </>
  );

  return (
    <section ref={secaoRef} id="plataforma" aria-labelledby="plataforma-titulo" className="tour3d relative scroll-mt-[72px] border-y border-linha bg-superficie">
      <div ref={painelRef} className="tour3d__painel">
        <div className="mx-auto grid h-full min-h-0 w-full max-w-7xl grid-rows-[auto_minmax(0,1fr)_auto] gap-3 px-5 py-5 sm:px-8 lg:grid-cols-[0.85fr_1.15fr] lg:grid-rows-1 lg:items-center lg:gap-x-14 lg:py-0">
          <div className="lg:col-start-1 lg:row-start-1">
            <h2 id="plataforma-titulo" className="max-w-lg text-[22px] leading-[1.2] sm:text-[28px] lg:text-[36px]">Tudo que sua igreja precisa para caminhar em unidade.</h2>
            <p className="mt-5 hidden max-w-md text-[15px] leading-7 text-texto-2 lg:block [@media(max-height:760px)]:hidden">Informações espalhadas em conversas, planilhas e anotações dificultam a rotina. Role a página e veja cada parte se encaixar.</p>
            {/* Computador (e movimento reduzido, em qualquer tela): lista completa, com a camada ativa aberta. */}
            <ol className={cn("mt-8", movimentoReduzido ? "block" : "hidden lg:block")}>
              {CAMADAS_DA_PLATAFORMA.map((camada, indice) => {
                const ativa = movimentoReduzido || indice === indiceAtivo;
                return (
                  <li key={camada.id} className="border-t border-linha first:border-t-0">
                    {movimentoReduzido ? (
                      <div className="flex items-center gap-3 pt-4">{cabecalhoDaCamada(camada, ativa)}</div>
                    ) : (
                      <button type="button" onClick={() => irParaCamada(indice)} aria-current={ativa ? "true" : undefined} className="flex min-h-11 w-full items-center gap-3 rounded-lg py-1.5 text-left">
                        {cabecalhoDaCamada(camada, ativa)}
                      </button>
                    )}
                    <div className={cn("grid transition-[grid-template-rows,opacity] duration-500 ease-out", ativa ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                      <div className="overflow-hidden"><p className="pb-3 pl-12 pt-1 text-sm leading-6 text-texto-2">{camada.descricao}</p></div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          <figure className="tour3d__cena relative lg:col-start-2 lg:row-start-1">
            <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 size-[70%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-ambar/10 blur-3xl" />
            <PilhaDaPlataforma indiceAtivo={movimentoReduzido ? undefined : indiceAtivo} />
            <figcaption className="sr-only">Ilustração em 3D: quatro camadas da plataforma (pessoas, escalas, louvor e comunidade) se separam conforme a página rola.</figcaption>
          </figure>

          {/* Celular: quatro botões de ícone e só o texto da camada em destaque (os demais ficam para leitores de tela). */}
          {movimentoReduzido ? null : (
            <div className="lg:hidden">
              <div className="flex gap-2">
                {CAMADAS_DA_PLATAFORMA.map((camada, indice) => (
                  <button
                    key={camada.id}
                    type="button"
                    onClick={() => irParaCamada(indice)}
                    aria-label={camada.titulo}
                    aria-current={indice === indiceAtivo ? "true" : undefined}
                    className={cn("flex size-11 items-center justify-center rounded-xl border transition-colors duration-300", indice === indiceAtivo ? "border-ambar bg-ambar text-sobre-ambar" : "border-linha bg-superficie-2 text-ambar-claro")}
                  >
                    <camada.Icone size={19} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                ))}
              </div>
              <div className="mt-3 min-h-[7.25rem]">
                {CAMADAS_DA_PLATAFORMA.map((camada, indice) => (
                  <div key={camada.id} className={indice === indiceAtivo ? "" : "sr-only"}>
                    <p className="font-display text-[17px] font-bold text-texto">{camada.titulo}</p>
                    <p className="mt-1.5 text-sm leading-6 text-texto-2">{camada.descricao}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      </div>
    </section>
  );
}
