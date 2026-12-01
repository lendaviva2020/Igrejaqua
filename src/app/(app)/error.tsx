"use client";

import { ErrorView } from "@/components/shared/error-view";

/** Erro numa página da área logada: o menu continua disponível em volta. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorView error={error} reset={reset} compact />;
}
