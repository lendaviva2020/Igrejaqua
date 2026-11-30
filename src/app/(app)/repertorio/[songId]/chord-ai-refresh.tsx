"use client";

import { useRouter } from "next/navigation";
import { updateVersionChordsAction } from "@/modules/repertoire/actions";
import { ChordAiPanel } from "../chord-ai-panel";

/** Página da música: gera e, depois de revisar, troca a cifra desta versão. */
export function ChordAiRefresh({ versionId, title, artist, songKey, emptyChords }: { versionId: string; title: string; artist: string; songKey: string; emptyChords: boolean }) {
  const router = useRouter();
  return (
    <ChordAiPanel
      defaultOpen={emptyChords}
      getSong={() => ({ title, artist, key: songKey })}
      applyLabel={emptyChords ? "Salvar cifra na música" : "Trocar a cifra desta música"}
      onApply={async (draft) => {
        const r = await updateVersionChordsAction({ versionId, chordpro: draft.chordpro });
        if (!r.ok) return r.error.message;
        router.refresh();
        return null;
      }}
    />
  );
}
