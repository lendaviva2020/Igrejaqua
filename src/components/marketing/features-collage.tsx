import { HandHeart, Music2 } from "lucide-react";
import type { ReactElement } from "react";

/**
 * Colagem de cartões da faixa clara "Tudo em um só lugar" (calendário, escalas, Modo Palco, comunidade).
 * Ilustração abstrata: sem datas, nomes, fotos nem letras de música (direitos autorais).
 */

const DIAS_DA_SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"] as const;
const FUNCOES = ["Vocal", "Violão", "Bateria", "Teclado"] as const;
const SELECIONADO = 17;

function Linha({ largura, escura = false }: { largura: string; escura?: boolean }): ReactElement {
  return <span className={`block h-2 rounded-full ${escura ? "bg-borda/60" : "bg-tinta/15"}`} style={{ width: largura }} />;
}

function Calendario(): ReactElement {
  return (
    <div className="rounded-2xl bg-papel p-5 shadow-[0_24px_50px_rgb(27_34_54/0.14)]">
      <p className="font-display text-[15px] font-bold text-tinta">Calendário</p>
      <div className="mt-3 grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold text-tinta-2">
        {DIAS_DA_SEMANA.map((dia, i) => <span key={i}>{dia}</span>)}
      </div>
      <div className="mt-2 grid grid-cols-7 gap-1.5">
        {Array.from({ length: 35 }, (_, i) => (
          <span key={i} className={`aspect-square rounded-md ${i === SELECIONADO ? "bg-ambar" : i % 6 === 2 ? "bg-tinta/15" : "bg-tinta/[0.06]"}`} />
        ))}
      </div>
    </div>
  );
}

function Escalas(): ReactElement {
  return (
    <div className="rounded-2xl bg-papel p-5 shadow-[0_24px_50px_rgb(27_34_54/0.14)]">
      <p className="font-display text-[15px] font-bold text-tinta">Escalas</p>
      <div className="mt-4 space-y-3">
        {FUNCOES.map((funcao) => (
          <div key={funcao} className="flex items-center gap-3 border-b border-tinta/10 pb-2.5 last:border-b-0 last:pb-0">
            <span className="size-8 shrink-0 rounded-full bg-tinta/10" />
            <span className="text-sm font-medium text-tinta">{funcao}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ModoPalco(): ReactElement {
  return (
    <div className="rounded-2xl bg-palco p-5 shadow-[0_24px_50px_rgb(10_13_20/0.4)]">
      <div className="flex items-center justify-between">
        <p className="font-display text-[15px] font-bold text-palco-txt">Modo Palco</p>
        <Music2 size={16} className="text-palco-acorde" strokeWidth={1.7} />
      </div>
      <p className="mt-5 font-mono text-[28px] font-medium leading-none text-palco-acorde">G</p>
      <div className="mt-4 space-y-2.5"><Linha largura="88%" escura /><Linha largura="64%" escura /></div>
      <div className="mt-5 h-1 rounded-full bg-linha"><span className="block h-full w-2/5 rounded-full bg-ambar" /></div>
    </div>
  );
}

function Comunidade(): ReactElement {
  return (
    <div className="rounded-2xl bg-papel p-5 shadow-[0_24px_50px_rgb(27_34_54/0.14)]">
      <div className="flex items-center gap-2">
        <span className="flex size-7 items-center justify-center rounded-full bg-ambar/20 text-ambar-tinta"><HandHeart size={15} strokeWidth={1.7} /></span>
        <p className="font-display text-[15px] font-bold text-tinta">Comunidade</p>
      </div>
      <div className="mt-4 space-y-2.5"><Linha largura="92%" /><Linha largura="70%" /></div>
    </div>
  );
}

export function FeaturesCollage(): ReactElement {
  return (
    <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-4"><Calendario /><Comunidade /></div>
      <div className="space-y-4 sm:pt-10"><Escalas /><ModoPalco /></div>
    </div>
  );
}
