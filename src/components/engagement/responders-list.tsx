import type { Responders } from "@/modules/content/queries";

/** Nomes de quem respondeu: só renderizado para quem gerencia o comunicado (a RLS já restringe os dados). */
export function RespondersList({ responders }: { responders: Responders | undefined }) {
  const going = responders?.going ?? [];
  const notGoing = responders?.notGoing ?? [];
  if (going.length + notGoing.length === 0) return null;
  return (
    <details className="group mt-3 rounded-controle border border-linha bg-fundo/40 px-3 py-2 text-sm">
      <summary className="min-h-9 cursor-pointer list-none py-1 font-semibold text-ambar-claro marker:hidden">Ver quem respondeu</summary>
      <div className="grid gap-3 pb-1 pt-2 sm:grid-cols-2">
        <section aria-label="Vão">
          <h3 className="mb-1 font-sans text-sm font-semibold text-texto">Vão ({going.length})</h3>
          {going.length === 0 ? <p className="text-texto-2">Ninguém ainda.</p> : <ul className="flex flex-wrap gap-1.5">{going.map((n, i) => <li key={`${n}-${i}`} className="rounded-full bg-superficie-2 px-2.5 py-0.5">{n}</li>)}</ul>}
        </section>
        <section aria-label="Não vão">
          <h3 className="mb-1 font-sans text-sm font-semibold text-texto">Não vão ({notGoing.length})</h3>
          {notGoing.length === 0 ? <p className="text-texto-2">Ninguém.</p> : <ul className="flex flex-wrap gap-1.5">{notGoing.map((n, i) => <li key={`${n}-${i}`} className="rounded-full bg-superficie-2 px-2.5 py-0.5 text-texto-2">{n}</li>)}</ul>}
        </section>
      </div>
    </details>
  );
}
