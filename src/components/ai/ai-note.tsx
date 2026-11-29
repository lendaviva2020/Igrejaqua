import { Sparkles } from "lucide-react";

/** Aviso fixo em todo conteúdo gerado: a IA é consultiva e a pessoa revisa. */
export function AiNote({ children = "Gerado por IA. Revise antes de usar." }: { children?: string }) {
  return (
    <p className="flex items-center gap-1.5 text-xs text-texto-2">
      <Sparkles aria-hidden="true" size={14} className="shrink-0 text-ambar" />{children}
    </p>
  );
}
