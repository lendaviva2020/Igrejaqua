"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/modules/notifications/actions";

export function MarkAllButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col gap-1">
      <Button type="button" variant="secondary" disabled={pending} onClick={() => { setError(null); start(async () => { const r = await markAllNotificationsReadAction(); if (r.ok) router.refresh(); else setError(r.error.message); }); }}>Marcar todas como lidas</Button>
      {error ? <span role="alert" className="text-xs text-perigo">{error}</span> : null}
    </span>
  );
}

export function MarkOneButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col gap-1">
      <Button type="button" variant="quiet" disabled={pending} onClick={() => { setError(null); start(async () => { const r = await markNotificationReadAction({ id }); if (r.ok) router.refresh(); else setError(r.error.message); }); }}>Marcar como lida</Button>
      {error ? <span role="alert" className="text-xs text-perigo">{error}</span> : null}
    </span>
  );
}
