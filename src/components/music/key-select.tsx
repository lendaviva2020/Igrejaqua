"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { transposeKey } from "@/lib/music-theory";

/** Escolha direta do tom (os 12 tons no modo da música). Só muda a exibição; a cifra guardada não muda. */
export function KeySelect({ originalKey, current, param = "tom", label = "Tom" }: { originalKey: string; current: string; param?: string; label?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const keys = Array.from({ length: 12 }, (_, i) => transposeKey(originalKey, i));
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <span>{label}</span>
      <select value={keys.includes(current) ? current : originalKey}
        onChange={(e) => { const next = new URLSearchParams(params.toString()); if (e.target.value === originalKey) next.delete(param); else next.set(param, e.target.value); router.replace(`?${next.toString()}`, { scroll: false }); }}
        className="min-h-11 rounded-controle border border-borda bg-fundo px-2 font-mono text-base text-texto">
        {keys.map((k) => <option key={k} value={k}>{k}{k === originalKey ? " (original)" : ""}</option>)}
      </select>
    </label>
  );
}
