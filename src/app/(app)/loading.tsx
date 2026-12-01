/** Retorno imediato enquanto a próxima página da área logada carrega. */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-4 py-2" aria-label="Carregando">
      <div className="h-9 w-2/3 max-w-md animate-pulse rounded-controle bg-superficie motion-reduce:animate-none" />
      <div className="h-4 w-1/2 max-w-sm animate-pulse rounded-controle bg-superficie motion-reduce:animate-none" />
      <div className="mt-4 h-40 w-full animate-pulse rounded-superficie bg-superficie motion-reduce:animate-none" />
      <span className="sr-only">Carregando…</span>
    </div>
  );
}
