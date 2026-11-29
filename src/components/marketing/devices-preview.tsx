import type { ReactElement } from "react";
import { PhonePreview } from "@/components/marketing/phone-preview";

/**
 * Notebook + celular da abertura da landing. Ilustração do produto real (tema escuro, barra lateral,
 * agenda e escalas). Sem nomes, números, datas nem fotos: só estrutura e rótulos de função.
 */

const MENU_LATERAL = ["w-[70%]", "w-[58%]", "w-[64%]", "w-[52%]", "w-[60%]", "w-[48%]"] as const;
const FUNCOES = ["Vocal", "Violão", "Bateria", "Teclado"] as const;

function Barra({ largura, forte = false }: { largura: string; forte?: boolean }): ReactElement {
  return <span className={`block h-1.5 rounded-full ${forte ? "bg-texto-2/50" : "bg-linha"}`} style={{ width: largura }} />;
}

function Notebook(): ReactElement {
  return (
    <div className="relative w-[90%]">
      <div className="rounded-t-2xl border border-borda/50 bg-superficie p-2 shadow-[0_40px_90px_rgb(0_0_0/0.5)]">
        <div className="grid aspect-[16/10] grid-cols-[22%_1fr] overflow-hidden rounded-xl bg-fundo">
          <div className="space-y-2.5 border-r border-linha p-3">
            <span className="mb-3 block h-2.5 w-[80%] rounded-full bg-ambar" />
            {MENU_LATERAL.map((largura) => <span key={largura} className={`block h-1.5 rounded-full bg-linha ${largura}`} />)}
          </div>
          <div className="min-w-0 p-3 sm:p-4">
            <p className="font-display text-[11px] font-bold text-texto sm:text-[13px]">Bem-vindo, igreja!</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-lg border border-linha bg-superficie p-2"><Barra largura="40%" forte /><div className="mt-1.5"><Barra largura="64%" /></div></div>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-[1.15fr_0.85fr] gap-2">
              <div className="rounded-lg border border-linha bg-superficie p-2.5">
                <p className="text-[8px] font-semibold text-texto sm:text-[9px]">Próximos compromissos</p>
                <div className="mt-2 space-y-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex items-center gap-2"><span className="size-5 shrink-0 rounded-md bg-superficie-2" /><div className="flex-1 space-y-1"><Barra largura={i === 1 ? "56%" : "72%"} forte /><Barra largura="34%" /></div></div>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-linha bg-superficie p-2.5">
                <p className="text-[8px] font-semibold text-texto sm:text-[9px]">Escalas da semana</p>
                <div className="mt-2 space-y-2">
                  {FUNCOES.map((funcao) => (
                    <div key={funcao} className="flex items-center gap-1.5"><span className="size-4 shrink-0 rounded-full bg-superficie-2" /><span className="text-[8px] text-texto-2">{funcao}</span></div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="mx-[-4%] h-2.5 rounded-b-[1.2rem] bg-gradient-to-b from-borda/60 to-linha" />
    </div>
  );
}

export function DevicesPreview(): ReactElement {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-[640px] pb-10 sm:pb-6">
      <div className="pointer-events-none absolute -inset-10 rounded-full bg-ambar/10 blur-3xl" />
      <Notebook />
      <div className="absolute -bottom-6 right-[-3%] origin-bottom-right scale-[0.5] sm:scale-[0.62] lg:scale-[0.72]">
        <PhonePreview />
      </div>
    </div>
  );
}
