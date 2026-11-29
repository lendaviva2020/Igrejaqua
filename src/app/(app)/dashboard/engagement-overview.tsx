import type { ReactNode } from "react";
import { percent } from "@/modules/engagement/math";
import type { EngagementOverview } from "@/modules/engagement/queries";

function Meter({ label, value, whole, children }: { label: string; value: number; whole: number; children: ReactNode }) {
  const pct = percent(value, whole);
  return (
    <div className="flex flex-col gap-1.5">
      <dt className="text-sm text-texto-2">{label}</dt>
      <dd>
        <p className="tabular text-2xl font-semibold leading-none">{pct}%<span className="ml-2 text-sm font-normal text-texto-2">{children}</span></p>
        <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-superficie-2"><div className="h-full rounded-full bg-ambar" style={{ width: `${pct}%` }} /></div>
      </dd>
    </div>
  );
}

function Count({ label, value, children }: { label: string; value: number; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <dt className="text-sm text-texto-2">{label}</dt>
      <dd className="tabular text-2xl font-semibold leading-none">{value}{children ? <span className="ml-2 text-sm font-normal text-texto-2">{children}</span> : null}</dd>
    </div>
  );
}

/** Visão geral do dono/administração: participação da igreja em comunicados e oração (sempre agregada). */
export function EngagementOverviewCard({ data, insights }: { data: EngagementOverview; insights: ReactNode }) {
  return (
    <section aria-labelledby="visao-geral" className="rounded-superficie border border-linha bg-superficie p-5">
      <div className="mb-4">
        <h2 id="visao-geral" className="text-xl">Visão geral da igreja</h2>
        <p className="text-sm text-texto-2">Últimos {data.days} dias, {data.activeMembers} {data.activeMembers === 1 ? "membro ativo" : "membros ativos"}. Só a administração vê este quadro.</p>
      </div>
      <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Meter label="Responderam aos comunicados" value={data.responders} whole={data.activeMembers}>{data.responders} de {data.activeMembers}</Meter>
        <Count label="Presenças confirmadas" value={data.going}>{data.notGoing} não vão, em {data.askedResponse} {data.askedResponse === 1 ? "comunicado" : "comunicados"}</Count>
        <Meter label="Intercessores" value={data.intercessors} whole={data.activeMembers}>{data.intercessors} de {data.activeMembers}, {data.praying} {data.praying === 1 ? "oração" : "orações"}</Meter>
        <Count label="Pedidos de oração" value={data.prayersOpen}>{data.prayersOpen === 1 ? "aberto" : "abertos"}, {data.prayersAnswered} {data.prayersAnswered === 1 ? "respondido" : "respondidos"}</Count>
      </dl>
      {insights}
    </section>
  );
}
