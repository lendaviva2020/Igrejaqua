import { CalendarCheck, Heart, Music2, UsersRound, type LucideIcon } from "lucide-react";
import type { CSSProperties, ReactElement } from "react";

/**
 * Pilha 3D da landing: quatro camadas (pessoas, escalas, louvor, comunidade) que se afastam conforme
 * a variável CSS `--p` (0 a 1) cresce. Ilustração: nenhuma camada exibe nomes, números, datas nem
 * letras (docs/UX_DESIGN.md, seção "Landing"). A geometria 3D vive em `globals.css` (.pilha3d).
 */

export type CamadaId = "pessoas" | "escalas" | "louvor" | "comunidade";

export interface CamadaDaPlataforma {
  readonly id: CamadaId;
  readonly titulo: string;
  readonly descricao: string;
  readonly Icone: LucideIcon;
}

export const CAMADAS_DA_PLATAFORMA: readonly CamadaDaPlataforma[] = [
  { id: "pessoas", titulo: "Pessoas e ministérios", descricao: "Organize membros, equipes, funções e lideranças em um só lugar. Cada pessoa sabe onde serve e com quem pode contar.", Icone: UsersRound },
  { id: "escalas", titulo: "Escalas sem confusão", descricao: "Monte escalas considerando disponibilidade, funções e participação. Envie convites e acompanhe as confirmações.", Icone: CalendarCheck },
  { id: "louvor", titulo: "Louvor organizado", descricao: "Centralize repertório, cifras, tons e setlists. A equipe chega ao ensaio sabendo o que tocar.", Icone: Music2 },
  { id: "comunidade", titulo: "Comunidade conectada", descricao: "Compartilhe avisos, devocionais e pedidos de oração, inclusive anônimos. A igreja fica próxima também durante a semana.", Icone: Heart },
] as const;

type EstiloComIndice = CSSProperties & { "--i": number };
type EstiloComProgresso = CSSProperties & { "--p": number };

const DIAS_DA_ESCALA: readonly boolean[] = [
  false, true, false, false, true, false, false,
  true, false, false, true, false, false, true,
  false, false, true, false, false, true, false,
];
const ACORDES: readonly string[] = ["G", "D/F#", "Em", "C"];

function Barra({ largura, destaque = false }: { largura: string; destaque?: boolean }): ReactElement {
  return <span className={`block h-2 rounded-full ${destaque ? "bg-ambar/60" : "bg-linha"}`} style={{ width: largura }} />;
}

function CorpoDaCamada({ id }: { id: CamadaId }): ReactElement {
  switch (id) {
    case "pessoas":
      return (
        <div className="space-y-3">
          {["64%", "52%", "58%", "44%"].map((largura) => (
            <div key={largura} className="flex items-center gap-3">
              <span className="size-8 shrink-0 rounded-full bg-superficie" />
              <div className="flex-1 space-y-1.5"><Barra largura={largura} /><Barra largura="34%" /></div>
            </div>
          ))}
        </div>
      );
    case "escalas":
      return (
        <div className="grid grid-cols-7 gap-1.5">
          {DIAS_DA_ESCALA.map((marcado, indice) => (
            <span key={indice} className={`aspect-square rounded-md ${marcado ? "bg-ambar" : "bg-superficie"}`} />
          ))}
        </div>
      );
    case "louvor":
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-x-5 gap-y-2 font-mono text-[15px] font-medium text-palco-acorde">
            {ACORDES.map((acorde) => <span key={acorde}>{acorde}</span>)}
          </div>
          <div className="space-y-2"><Barra largura="92%" /><Barra largura="70%" /><Barra largura="82%" /></div>
        </div>
      );
    case "comunidade":
      return (
        <div className="space-y-3">
          <div className="rounded-xl bg-superficie-2 p-3"><div className="space-y-1.5"><Barra largura="80%" /><Barra largura="52%" /></div></div>
          <div className="ml-8 rounded-xl border border-ambar/40 p-3"><div className="space-y-1.5"><Barra largura="68%" destaque /><Barra largura="40%" destaque /></div></div>
        </div>
      );
  }
}

interface PilhaDaPlataformaProps {
  /**
   * Progresso fixo (0 a 1), usado onde a pilha não é animada (hero). Se omitido, a pilha herda `--p`
   * do ancestral que o atualiza (tour com rolagem).
   */
  readonly progresso?: number | undefined;
  /** Índice da camada em destaque; as demais ficam mais discretas. Omitido: todas iguais. */
  readonly indiceAtivo?: number | undefined;
}

/** Decorativa: quem usa deve fornecer a descrição acessível (figcaption) e ocultar esta árvore. */
export function PilhaDaPlataforma({ progresso, indiceAtivo }: PilhaDaPlataformaProps): ReactElement {
  const estilo: EstiloComProgresso | undefined = progresso === undefined ? undefined : { "--p": progresso };
  return (
    <div className="cena3d" aria-hidden="true">
      <div className="pilha3d" data-foco={indiceAtivo === undefined ? undefined : "true"} style={estilo}>
        {CAMADAS_DA_PLATAFORMA.map(({ id, titulo, Icone }, indice) => {
          const estiloCamada: EstiloComIndice = { "--i": indice };
          return (
            <div key={id} className="camada3d" data-ativa={indiceAtivo === indice ? "true" : undefined} style={estiloCamada}>
              <div className="camada3d__face">
                <div className="mb-4 flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-superficie-2 text-ambar-claro"><Icone size={17} strokeWidth={1.7} /></span>
                  <span className="font-display text-[14px] font-bold text-texto">{titulo}</span>
                </div>
                <CorpoDaCamada id={id} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
