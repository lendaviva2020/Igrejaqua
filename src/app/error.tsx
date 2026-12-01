"use client";

import { ErrorView } from "@/components/shared/error-view";

/** Erros de qualquer página (inclusive do layout da área logada) caem aqui, em português. */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main id="conteudo" className="bg-fundo text-texto"><ErrorView error={error} reset={reset} homeHref="/" /></main>;
}
