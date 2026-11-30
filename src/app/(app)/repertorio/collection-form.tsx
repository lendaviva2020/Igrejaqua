"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { createCollectionAction } from "@/modules/repertoire/library-org-actions";

export function CollectionForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setMessage(null);
    start(async () => {
      const r = await createCollectionAction({ name });
      if (r.ok) { setName(""); setMessage({ ok: true, text: "Coleção criada." }); router.refresh(); } else setMessage({ ok: false, text: r.error.message });
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row" noValidate>
      <label htmlFor="nova-colecao" className="sr-only">Nome da nova coleção</label>
      <input id="nova-colecao" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Nome da nova coleção" className="min-h-11 min-w-0 flex-1 rounded-controle border border-borda bg-fundo px-3 text-base" />
      <Button type="submit" variant="secondary" disabled={pending || name.trim() === ""}>{pending ? "Criando…" : "Criar coleção"}</Button>
      <p role={message?.ok === false ? "alert" : "status"} className={message === null ? "sr-only" : message.ok ? "self-center text-sm text-sucesso" : "self-center text-sm text-perigo"}>{message?.text ?? ""}</p>
    </form>
  );
}
