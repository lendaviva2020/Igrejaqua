"use client";

import { useOptimistic, useState, useTransition } from "react";
import { setSongInCollectionAction } from "@/modules/repertoire/library-org-actions";

/** Liga/desliga a música em cada coleção da igreja (quem cuida do repertório). */
export function CollectionToggles({ songId, collections }: { songId: string; collections: readonly { id: string; name: string; inCollection: boolean }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [state, apply] = useOptimistic(collections, (current, change: { id: string; on: boolean }) => current.map((c) => (c.id === change.id ? { ...c, inCollection: change.on } : c)));
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="mb-1 text-sm font-semibold">Coleções</legend>
      {state.map((c) => (
        <label key={c.id} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-linha px-3 text-sm has-[:checked]:border-ambar has-[:checked]:bg-superficie-2">
          <input type="checkbox" className="size-4 accent-ambar" checked={c.inCollection} disabled={pending}
            onChange={(e) => { const on = e.target.checked; setError(null); start(async () => { apply({ id: c.id, on }); const r = await setSongInCollectionAction({ collectionId: c.id, songId, inCollection: on }); if (!r.ok) setError(r.error.message); }); }} />
          {c.name}
        </label>
      ))}
      {error ? <span role="alert" className="w-full text-xs text-perigo">{error}</span> : null}
    </fieldset>
  );
}
