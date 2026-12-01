"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Minimize, Pause, Play } from "lucide-react";

const SPEEDS = [8, 12, 18, 26, 36, 50, 70] as const; // pixels por segundo

/**
 * Rolagem automática (iniciar/pausar, 7 velocidades) e tela cheia para o Modo Palco.
 * A rolagem só começa por ação da pessoa, para ao tocar na tela ou rolar à mão, e para sozinha no fim da página.
 * Teclado: Espaço inicia/pausa; ↑/↓ mudam a velocidade.
 */
export function StageControls() {
  const [playing, setPlaying] = useState(false);
  const [speedIndex, setSpeedIndex] = useState(2);
  const [fullscreen, setFullscreen] = useState(false);
  const frame = useRef<number | null>(null);
  const last = useRef<number | null>(null);
  const carry = useRef(0);
  const controls = useRef<HTMLDivElement>(null);

  const stop = useCallback((): void => { setPlaying(false); }, []);

  useEffect(() => {
    if (!playing) return;
    const speed = SPEEDS[speedIndex] ?? 18;
    const tick = (now: number): void => {
      const dt = last.current === null ? 0 : (now - last.current) / 1000;
      last.current = now;
      carry.current += speed * dt;
      const step = Math.floor(carry.current);
      if (step >= 1) { window.scrollBy(0, step); carry.current -= step; }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) { setPlaying(false); return; }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    // Tocar/rolar a cifra pausa; tocar nos próprios controles (Pausar, +/−) não pode pausar nem religar por engano.
    const interrupt = (e: Event): void => {
      if (e.target instanceof Node && controls.current?.contains(e.target) === true) return;
      setPlaying(false);
    };
    window.addEventListener("wheel", interrupt, { passive: true });
    window.addEventListener("touchstart", interrupt, { passive: true });
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null; last.current = null; carry.current = 0;
      window.removeEventListener("wheel", interrupt);
      window.removeEventListener("touchstart", interrupt);
    };
  }, [playing, speedIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(e.target.tagName)) return;
      if (e.code === "Space") { e.preventDefault(); setPlaying((p) => !p); }
      else if (e.key === "ArrowUp") setSpeedIndex((i) => Math.min(i + 1, SPEEDS.length - 1));
      else if (e.key === "ArrowDown") setSpeedIndex((i) => Math.max(i - 1, 0));
    };
    const onFs = (): void => setFullscreen(document.fullscreenElement !== null);
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("fullscreenchange", onFs); };
  }, []);

  const toggleFullscreen = async (): Promise<void> => {
    try {
      if (document.fullscreenElement !== null) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setFullscreen(false); // navegador sem suporte (ex.: iPhone): a página continua normal
    }
  };

  const ctl = "inline-flex min-h-12 min-w-12 items-center justify-center gap-2 border border-palco-mudo px-3 text-palco-txt focus-visible:outline-2 focus-visible:outline-palco-acorde disabled:opacity-40";
  return (
    <div ref={controls} role="group" aria-label="Rolagem e tela" className="fixed inset-x-0 bottom-0 z-40 flex flex-wrap items-center justify-center gap-2 border-t border-palco-mudo/40 bg-palco/95 px-3 py-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] backdrop-blur">
      <button type="button" className={ctl} onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
        {playing ? <Pause aria-hidden="true" size={20} /> : <Play aria-hidden="true" size={20} />}<span>{playing ? "Pausar" : "Rolar"}</span>
      </button>
      <button type="button" className={ctl} onClick={() => setSpeedIndex((i) => Math.max(i - 1, 0))} disabled={speedIndex === 0} aria-label="Rolar mais devagar">−</button>
      <span className="tabular min-w-20 text-center text-sm text-palco-mudo" aria-live="polite">Velocidade {speedIndex + 1}/{SPEEDS.length}</span>
      <button type="button" className={ctl} onClick={() => setSpeedIndex((i) => Math.min(i + 1, SPEEDS.length - 1))} disabled={speedIndex === SPEEDS.length - 1} aria-label="Rolar mais rápido">+</button>
      <button type="button" className={ctl} onClick={() => { stop(); void toggleFullscreen(); }} aria-pressed={fullscreen}>
        {fullscreen ? <Minimize aria-hidden="true" size={20} /> : <Maximize aria-hidden="true" size={20} />}<span className="sr-only sm:not-sr-only">{fullscreen ? "Sair da tela cheia" : "Tela cheia"}</span>
      </button>
    </div>
  );
}
