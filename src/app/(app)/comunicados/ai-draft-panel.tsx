"use client";

import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CONTENT_TONES, type ContentTone } from "@/modules/ai-assist/tones";
import { draftContentAction, type ContentDraft } from "@/modules/ai-assist/actions";

const TONE_LABEL: Record<ContentTone, string> = { acolhedor: "Acolhedor", formal: "Formal", jovem: "Jovem" };

/**
 * Assistente de escrita: a liderança descreve o assunto e recebe um rascunho no formulário abaixo.
 * Nada é publicado aqui; o rascunho só vira comunicado quando a pessoa revisa e publica.
 */
export function AiDraftPanel({ kind, audienceLabel, scriptureHint, onDraft }: {
  kind: "announcement" | "devotional";
  audienceLabel: string;
  scriptureHint: string;
  onDraft: (draft: ContentDraft) => void;
}) {
  const [notes, setNotes] = useState("");
  const [tone, setTone] = useState<ContentTone>("acolhedor");
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);

  const generate = (): void => {
    setMessage(null);
    start(async () => {
      const r = await draftContentAction({ kind, tone, notes, audienceLabel, ...(kind === "devotional" && scriptureHint.trim() ? { scriptureHint } : {}) });
      if (!r.ok) { setMessage({ kind: "error", text: r.error.message }); return; }
      onDraft(r.data);
      setMessage({ kind: "ok", text: "Rascunho colocado no formulário. Revise o texto antes de publicar." });
    });
  };

  return (
    <details className="rounded-superficie border border-ambar/40 bg-superficie">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-semibold marker:hidden">
        <Sparkles aria-hidden="true" size={18} className="text-ambar" />Escrever com IA
      </summary>
      <div className="flex flex-col gap-3 border-t border-linha px-4 pb-4 pt-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {kind === "announcement" ? "O que você quer avisar?" : "Sobre o que é o devocional?"}
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} maxLength={3000}
            placeholder={kind === "announcement" ? "Ex.: retiro de jovens dia 14/12, sábado, saída às 7h da igreja, levar roupa de cama, inscrição com a Ana até domingo" : "Ex.: confiar em Deus na ansiedade, Filipenses 4:6-7"}
            className="rounded-controle border border-borda bg-fundo p-3 text-base font-normal" aria-describedby="ia-dica" />
        </label>
        <p id="ia-dica" className="text-xs text-texto-2">Escreva só o necessário. E-mails, telefones e CPFs são removidos antes de enviar à IA.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">Tom
            <select value={tone} onChange={(e) => setTone(e.target.value as ContentTone)} className="min-h-11 rounded-controle border border-borda bg-fundo px-3 font-normal">
              {CONTENT_TONES.map((t) => <option key={t} value={t}>{TONE_LABEL[t]}</option>)}
            </select>
          </label>
          <Button type="button" onClick={generate} disabled={pending || notes.trim().length < 10}>
            <Sparkles aria-hidden="true" size={16} />{pending ? "Escrevendo…" : "Gerar rascunho"}
          </Button>
        </div>
        <p role={message?.kind === "error" ? "alert" : "status"} className={message === null ? "sr-only" : message.kind === "error" ? "text-sm text-perigo" : "text-sm text-sucesso"}>{message?.text ?? ""}</p>
      </div>
    </details>
  );
}
