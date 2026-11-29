"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { ROLE_LABEL } from "@/components/layout/app-shell-labels";
import { joinWithCodeAction, type JoinOutcome } from "@/modules/churches/actions";
import { switchAccountAction } from "@/modules/identity/actions";

export function JoinByLinkButton({ code, email, next }: { code: string; email: string; next: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<JoinOutcome | null>(null);

  const request = () => {
    setError(null);
    start(async () => {
      const r = await joinWithCodeAction({ code });
      if (!r.ok) { setError(r.error.message); return; }
      setOutcome(r.data);
    });
  };

  if (outcome?.alreadyMember) {
    return (
      <div role="status" className="flex flex-col gap-3 rounded-superficie border border-ambar bg-superficie-2 p-4">
        <p className="font-medium">A conta {email} já faz parte de {outcome.churchName ?? "esta igreja"}{outcome.role ? ` como ${ROLE_LABEL[outcome.role]}` : ""}.</p>
        <p className="text-sm text-texto-2">Nada foi alterado. Se você queria entrar com outra pessoa, saia desta conta primeiro.</p>
        <div className="flex flex-wrap gap-2">
          <form action={switchAccountAction}><input type="hidden" name="next" value={next} /><Button type="submit">Sair e usar outra conta</Button></form>
          <Link href="/selecionar-igreja" className={buttonClasses("secondary")}>Continuar com esta conta</Link>
        </div>
      </div>
    );
  }
  if (outcome !== null && outcome.status === "active") {
    return (
      <div role="status" className="rounded-superficie border border-ambar bg-superficie-2 p-4">
        <p className="font-medium">Pronto, você entrou na igreja.</p>
        <Link href="/dashboard" className={buttonClasses("primary", "mt-3")}>Ir para o painel</Link>
      </div>
    );
  }
  if (outcome !== null) {
    return (
      <div role="status" className="rounded-superficie border border-ambar bg-superficie-2 p-4">
        <p className="font-medium">Pedido enviado para {outcome.churchName ?? "a igreja"}.</p>
        <p className="mt-1 text-sm text-texto-2">Assim que a administração aprovar, a igreja aparece em <Link className="underline" href="/selecionar-igreja">Sua igreja</Link> e você já pode entrar.</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Button type="button" onClick={request} disabled={pending}>{pending ? "Enviando pedido…" : "Pedir para entrar"}</Button>
      {error ? <p role="alert" className="text-sm text-perigo">{error}</p> : null}
    </div>
  );
}
