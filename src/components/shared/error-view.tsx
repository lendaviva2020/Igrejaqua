"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * Tela de erro em português com saída clara: tentar de novo (re-renderiza o segmento) ou voltar ao painel.
 * O detalhe técnico fica só no log do servidor; aqui aparece apenas o código de referência (digest).
 */
export function ErrorView({ error, reset, homeHref = "/dashboard", compact = false }: { error: Error & { digest?: string }; reset: () => void; homeHref?: string; compact?: boolean }) {
  useEffect(() => {
    console.error("ui_error_boundary", error.digest ?? error.name);
  }, [error]);
  return (
    <section role="alert" aria-labelledby="erro-titulo" className={compact ? "mx-auto max-w-lg py-10 text-center" : "mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-6 text-center"}>
      <h1 id="erro-titulo" className="text-3xl">Algo deu errado</h1>
      <p className="mt-2 text-texto-2">Não foi possível carregar esta página agora. Pode ser uma falha momentânea de conexão. Tente de novo; se continuar, avise a liderança da igreja.</p>
      {error.digest ? <p className="mt-2 text-xs text-texto-2">Código para suporte: <span className="font-mono">{error.digest}</span></p> : null}
      <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
        <button type="button" onClick={reset} className="inline-flex min-h-12 items-center justify-center rounded-full bg-ambar px-7 text-sm font-semibold text-sobre-ambar hover:bg-ambar-claro">Tentar de novo</button>
        <Link href={homeHref} className="inline-flex min-h-12 items-center justify-center rounded-full border border-borda px-7 text-sm font-semibold text-texto hover:border-ambar">Voltar ao início</Link>
      </div>
    </section>
  );
}
