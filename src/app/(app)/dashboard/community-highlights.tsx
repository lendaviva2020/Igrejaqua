import Link from "next/link";
import { ArrowRight, HandHeart, Megaphone } from "lucide-react";
import { ResponseButtons } from "@/components/engagement/response-buttons";
import type { ContentItem, ResponseCounts } from "@/modules/content/queries";
import { CONTENT_KIND_LABEL } from "@/modules/content/schemas";
import type { PrayerItem } from "@/modules/prayer/queries";
import { PrayerActions } from "../oracao/prayer-actions";

function SectionHeading({ id, icon, title, href, linkLabel }: { id: string; icon: "megaphone" | "prayer"; title: string; href: string; linkLabel: string }) {
  const Icon = icon === "megaphone" ? Megaphone : HandHeart;
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 id={id} className="flex items-center gap-2 text-xl"><Icon aria-hidden="true" size={20} strokeWidth={1.75} className="text-ambar" />{title}</h2>
      <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-ambar-claro hover:underline">{linkLabel}<ArrowRight aria-hidden="true" size={15} /></Link>
    </div>
  );
}

/** Comunicados recentes, com "Eu vou / Não vou" e os totais visíveis para todos. */
export function AnnouncementsHighlight({ items, counts, dateFormat }: { items: readonly ContentItem[]; counts: ReadonlyMap<string, ResponseCounts>; dateFormat: Intl.DateTimeFormat }) {
  return (
    <section aria-labelledby="painel-comunicados" className="min-w-0">
      <SectionHeading id="painel-comunicados" icon="megaphone" title="Comunicados" href="/comunicados" linkLabel="Ver todos" />
      {items.length === 0 ? (
        <p className="rounded-superficie border border-dashed border-borda px-4 py-6 text-sm text-texto-2">Nenhum comunicado publicado. Os avisos da liderança aparecem aqui.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((c) => {
            const t = counts.get(c.id);
            return (
              <li key={c.id} className="rounded-superficie border border-linha bg-superficie p-4">
                <p className="text-xs text-texto-2">
                  <span className="font-semibold text-ambar-claro">{CONTENT_KIND_LABEL[c.kind]}</span>
                  {c.published_at ? <> em <time dateTime={c.published_at}>{dateFormat.format(new Date(c.published_at))}</time></> : null}
                </p>
                <h3 className="mt-1 font-sans text-lg font-semibold leading-snug">
                  <Link href={`/comunicados#c-${c.id}`} prefetch={false} className="hover:underline">{c.title}</Link>
                </h3>
                <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-texto-2">{c.body_md}</p>
                {c.asks_response ? <ResponseButtons contentId={c.id} title={c.title} going={t?.going ?? 0} notGoing={t?.notGoing ?? 0} mine={t?.mine ?? null} /> : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Pedidos de oração abertos, com "Vou orar" e quantas pessoas estão orando. */
export function PrayersHighlight({ items, dateFormat }: { items: readonly PrayerItem[]; dateFormat: Intl.DateTimeFormat }) {
  return (
    <section aria-labelledby="painel-oracao" className="min-w-0">
      <SectionHeading id="painel-oracao" icon="prayer" title="Pedidos de oração" href="/oracao" linkLabel="Ver todos" />
      {items.length === 0 ? (
        <p className="rounded-superficie border border-dashed border-borda px-4 py-6 text-sm text-texto-2">Nenhum pedido aberto. <Link href="/oracao" prefetch={false} className="font-semibold text-ambar-claro hover:underline">Compartilhar um pedido</Link></p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((p) => (
            <li key={p.id} className="rounded-superficie border border-linha bg-superficie p-4">
              <p className="line-clamp-4 whitespace-pre-line">{p.body}</p>
              <p className="mt-1 text-xs text-texto-2">{p.authorName ?? "Anônimo"}, <time dateTime={p.createdAt}>{dateFormat.format(new Date(p.createdAt))}</time></p>
              <PrayerActions requestId={p.id} iPray={p.iPray} count={p.prayingCount} canModerate={false} status={p.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
