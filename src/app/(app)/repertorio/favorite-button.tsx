"use client";

import { useOptimistic, useTransition } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { setFavoriteSongAction } from "@/modules/repertoire/library-org-actions";

/** Estrela de favorito (pessoal). Resposta imediata; o servidor confirma em seguida. */
export function FavoriteButton({ songId, title, favorite }: { songId: string; title: string; favorite: boolean }) {
  const [pending, start] = useTransition();
  const [on, setOn] = useOptimistic(favorite);
  return (
    <button type="button" aria-pressed={on} disabled={pending}
      aria-label={on ? `Tirar ${title} dos favoritos` : `Favoritar ${title}`}
      onClick={() => start(async () => { setOn(!on); await setFavoriteSongAction({ songId, favorite: !on }); })}
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-texto-2 hover:text-ambar focus-visible:outline-2 focus-visible:outline-ambar">
      <Star aria-hidden="true" size={20} className={cn(on ? "fill-ambar text-ambar" : "")} />
    </button>
  );
}
