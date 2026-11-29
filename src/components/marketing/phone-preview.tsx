import { CalendarDays, HandHeart, LayoutDashboard, Library, Menu, type LucideIcon } from "lucide-react";
import type { ReactElement } from "react";

/**
 * Ilustração do app no celular (tela "Minha semana"), na abertura da landing.
 * Reproduz a estrutura real do produto (docs/UX_DESIGN.md): bloco de data, linha de agenda com
 * "Confirmo / Não posso" e barra inferior de 5 itens. Sem nomes, números, datas nem fotos.
 */

const BARRA_INFERIOR: readonly { readonly rotulo: string; readonly Icone: LucideIcon }[] = [
  { rotulo: "Painel", Icone: LayoutDashboard },
  { rotulo: "Agenda", Icone: CalendarDays },
  { rotulo: "Repertório", Icone: Library },
  { rotulo: "Oração", Icone: HandHeart },
  { rotulo: "Menu", Icone: Menu },
];

function Linha({ largura, forte = false }: { largura: string; forte?: boolean }): ReactElement {
  return <span className={`block h-2 rounded-full ${forte ? "bg-texto-2/50" : "bg-linha"}`} style={{ width: largura }} />;
}

function Compromisso({ larguraTitulo }: { larguraTitulo: string }): ReactElement {
  return (
    <div className="rounded-2xl border border-linha bg-superficie p-3">
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl bg-superficie-2">
          <Linha largura="1.1rem" forte />
          <Linha largura="1.4rem" />
        </span>
        <div className="min-w-0 flex-1 space-y-2"><Linha largura={larguraTitulo} forte /><Linha largura="40%" /></div>
      </div>
      <div className="mt-3 flex gap-2">
        <span className="flex-1 rounded-full bg-ambar py-1.5 text-center text-[11px] font-semibold text-sobre-ambar">Confirmo</span>
        <span className="flex-1 rounded-full border border-borda py-1.5 text-center text-[11px] font-semibold text-texto">Não posso</span>
      </div>
    </div>
  );
}

export function PhonePreview(): ReactElement {
  return (
    <div aria-hidden="true" className="relative mx-auto w-[272px] sm:w-[300px]">
      <div className="pointer-events-none absolute -inset-10 rounded-full bg-ambar/10 blur-3xl" />
      <div className="relative rounded-[2.6rem] border border-borda/60 bg-fundo p-2.5 shadow-[0_40px_90px_rgb(0_0_0/0.55)] lg:[transform:perspective(1400px)_rotateY(-11deg)_rotateX(3deg)]">
        <div className="flex aspect-[9/18.5] flex-col overflow-hidden rounded-[2.1rem] bg-fundo">
          <div className="flex justify-center pt-2.5"><span className="h-1.5 w-16 rounded-full bg-superficie-2" /></div>
          <div className="px-4 pb-3 pt-4">
            <p className="font-display text-[17px] font-bold text-texto">Minha semana</p>
            <p className="mt-0.5 text-[11px] text-texto-2">Responda direto na linha do compromisso.</p>
          </div>
          <div className="flex-1 space-y-3 overflow-hidden px-4">
            <Compromisso larguraTitulo="68%" />
            <Compromisso larguraTitulo="54%" />
            <div className="brilho-ambar rounded-2xl border border-linha bg-superficie-2 p-3.5">
              <p className="text-[11px] text-texto-2">Uma igreja, muitos dons.</p>
              <p className="mt-1 text-[12px] font-semibold text-texto">Cada pessoa faz parte da missão.</p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-5 border-t border-linha bg-superficie px-1 pb-3 pt-2.5">
            {BARRA_INFERIOR.map(({ rotulo, Icone }, indice) => (
              <span key={rotulo} className={`flex flex-col items-center gap-1 text-[9.5px] ${indice === 1 ? "font-semibold text-ambar-claro" : "text-texto-2"}`}>
                <Icone size={17} strokeWidth={1.7} />
                {rotulo}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
