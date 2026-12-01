"use client";

import { ErrorView } from "@/components/shared/error-view";
import "./globals.css";

/** Último recurso: erro no próprio layout raiz. Precisa declarar <html> e <body>. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="pt-BR">
      <body className="bg-fundo text-texto">
        <ErrorView error={error} reset={reset} homeHref="/" />
      </body>
    </html>
  );
}
