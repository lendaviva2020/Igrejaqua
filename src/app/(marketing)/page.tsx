import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Building2, CalendarCheck, Check, ChevronDown, Music2, ShieldCheck, UsersRound, HandHeart, type LucideIcon } from "lucide-react";
import { DevicesPreview } from "@/components/marketing/devices-preview";
import { FeaturesCollage } from "@/components/marketing/features-collage";
import { PlatformTour } from "@/components/marketing/platform-tour";
import { SocialIcon } from "@/components/marketing/social-icons";
import { BrandName, Logo } from "@/components/shared/logo";
import { siteConfig } from "@/lib/site";
import { buildHomeStructuredData, serializeJsonLd } from "@/lib/seo/structured-data";

const HOME_DESCRIPTION = "Ministérios, escalas, cultos, ensaios e louvor da sua igreja em um só lugar. Organização que aproxima pessoas.";
export const metadata: Metadata = {
  title: { absolute: "IGREJAQUA · Gestão de igreja, escalas e louvor" },
  description: HOME_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { url: "/", title: "IGREJAQUA · Gestão de igreja, escalas e louvor", description: HOME_DESCRIPTION },
};


const FATOS: readonly { readonly Icone: LucideIcon; readonly titulo: string; readonly texto: string }[] = [
  { Icone: Building2, titulo: "Gestão da igreja", texto: "Membros, ministérios e lideranças" },
  { Icone: CalendarCheck, titulo: "Escalas sem confusão", texto: "Disponibilidade e confirmações" },
  { Icone: Music2, titulo: "Louvor completo", texto: "Repertório, cifras e Modo Palco" },
  { Icone: UsersRound, titulo: "Comunidade ativa", texto: "Avisos, devocionais e oração" },
  { Icone: ShieldCheck, titulo: "Segurança e privacidade", texto: "Dados separados por igreja" },
];

const RECURSOS: readonly string[] = ["Agenda e eventos", "Escalas e confirmações", "Repertório e cifras", "Pedidos de oração", "Avisos e comunicados", "Financeiro e contribuições"];

interface Plano {
  readonly nome: string;
  readonly para: string;
  readonly preco: number;
  readonly itens: readonly string[];
  readonly destaque: boolean;
  readonly acao: "cadastro" | "contato";
}

const PLANOS: readonly Plano[] = [
  { nome: "Essencial", para: "Para igrejas em crescimento", preco: 49, destaque: false, acao: "cadastro", itens: ["Gestão de membros", "Agenda e escalas", "Repertório básico"] },
  { nome: "Pro", para: "Para igrejas ativas", preco: 89, destaque: true, acao: "cadastro", itens: ["Todos os recursos Essencial", "Modo Palco completo", "IA como apoio, desligada até a igreja ativar"] },
  { nome: "Corporativo", para: "Para grandes igrejas", preco: 149, destaque: false, acao: "contato", itens: ["Todos os recursos Pro", "Suporte prioritário"] },
];

const PERGUNTAS: readonly { readonly pergunta: string; readonly resposta: string }[] = [
  { pergunta: "Preciso instalar algum aplicativo?", resposta: "Não é preciso baixar nada em loja. O IGREJAQUA abre no navegador do celular e pode ser adicionado à tela inicial, como um aplicativo." },
  { pergunta: "Os dados da minha igreja ficam misturados com os de outras?", resposta: "Não. Cada igreja tem os seus dados separados, e cada pessoa só enxerga o que a sua função permite: administração, liderança ou membro." },
  { pergunta: "A inteligência artificial publica alguma coisa sozinha?", resposta: "Não. Os recursos de inteligência artificial vêm desligados e só funcionam se a igreja ativar. Eles apenas sugerem; a liderança revisa, ajusta e publica." },
  { pergunta: "E se a internet cair na hora do culto?", resposta: "As páginas do Modo Palco que você já abriu ficam guardadas no aparelho para abrir de novo se a conexão cair. O que você ainda não abriu precisa de internet." },
  { pergunta: "Posso testar antes de decidir?", resposta: "Pode. Criar a conta da igreja é gratuito: você cadastra a igreja, convida a equipe e conhece o sistema." },
];

const BOTAO_OURO = "inline-flex min-h-12 items-center justify-center gap-3 rounded-full bg-ambar px-7 text-sm font-semibold text-sobre-ambar transition hover:bg-ambar-claro";

function Eyebrow({ children, sobreClaro = false }: { children: string; sobreClaro?: boolean }) {
  return (
    <p className={`mb-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-[2px] ${sobreClaro ? "text-ambar-tinta" : "text-ambar-claro"}`}>
      <span className={`h-px w-8 ${sobreClaro ? "bg-ambar-tinta" : "bg-ambar"}`} aria-hidden="true" />{children}
    </p>
  );
}

export default function HomePage() {
  const site = siteConfig();
  const year = new Date().getFullYear();
  return (
    <div className="min-h-dvh overflow-x-clip bg-fundo text-texto">
      {/* Bloco de dados (não executável): conteúdo escapado em serializeJsonLd. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildHomeStructuredData(site)) }} />
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-ambar focus:p-3 focus:text-sobre-ambar">Pular para o conteúdo</a>

      <header className="sticky top-0 z-50 border-b border-linha bg-fundo/90 backdrop-blur-md">
        <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-3 px-5 sm:px-8">
          <Link href="/" className="flex items-center gap-3" aria-label="IGREJAQUA, início">
            <Logo size={34} decorative />
            <BrandName className="text-[19px]" />
          </Link>
          <nav aria-label="Principal" className="hidden items-center gap-8 md:flex">
            {[["#inicio", "Início"], ["#plataforma", "Funcionalidades"], ["#planos", "Planos"], ["#perguntas", "Perguntas"]].map(([href, label]) => (
              <a key={href} href={href} className="text-sm text-texto-2 transition hover:text-texto">{label}</a>
            ))}
          </nav>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link href="/login" className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-texto-2 transition hover:text-texto">Entrar</Link>
            <Link href="/cadastro" className="inline-flex min-h-11 items-center rounded-full bg-ambar px-4 text-sm font-semibold text-sobre-ambar transition hover:bg-ambar-claro sm:px-5">
              <span className="sm:hidden">Testar grátis</span><span className="hidden sm:inline">Testar gratuitamente</span>
            </Link>
          </div>
        </div>
      </header>

      <main id="conteudo">
        <section id="inicio" aria-labelledby="abertura-titulo" className="relative overflow-hidden bg-gradient-to-b from-fundo via-fundo to-superficie px-5 pb-16 pt-12 sm:px-8 sm:pt-20 lg:pb-20 lg:pt-24">
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-2/3 brilho-ambar opacity-70" />
          <svg aria-hidden="true" viewBox="0 0 1440 220" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-40 w-full text-ambar/25 sm:h-52">
            <path d="M0 160 C 380 40, 900 260, 1440 70" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M0 190 C 420 80, 940 280, 1440 110" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.6" />
          </svg>
          <div className="relative mx-auto grid max-w-7xl items-center gap-14 lg:grid-cols-[1fr_1.05fr] lg:gap-8">
            <div className="max-w-xl">
              <Eyebrow>Plataforma completa</Eyebrow>
              <h1 id="abertura-titulo" className="text-[38px] leading-[1.1] tracking-[-0.01em] sm:text-[52px] lg:text-[58px]">Sua igreja mais organizada, conectada e preparada para <span className="text-ambar-claro">servir.</span></h1>
              <p className="mt-7 max-w-lg text-[17px] leading-8 text-texto-2 sm:text-[18px]">
                O IGREJAQUA reúne escalas, cultos, ensaios, louvor e comunidade em um só lugar, com uma experiência simples para toda a igreja.
              </p>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                <Link href="/cadastro" className={BOTAO_OURO}>Testar gratuitamente<ArrowRight size={16} aria-hidden="true" /></Link>
                <a href="#plataforma" className="inline-flex min-h-12 items-center justify-center rounded-full border border-borda px-7 text-sm font-semibold text-texto transition hover:border-ambar">Conheça a plataforma</a>
              </div>
            </div>
            <figure className="flex justify-center">
              <DevicesPreview />
              <figcaption className="sr-only">Ilustração do IGREJAQUA em um notebook e em um celular: painel da igreja, agenda, escalas da semana e a tela Minha semana.</figcaption>
            </figure>
          </div>
        </section>

        <section aria-label="Recursos principais" className="border-y border-linha bg-superficie px-5 py-10 sm:px-8">
          <ul className="mx-auto grid max-w-7xl gap-8 sm:grid-cols-2 lg:grid-cols-5 lg:gap-0">
            {FATOS.map(({ Icone, titulo, texto }) => (
              <li key={titulo} className="flex flex-col items-center text-center lg:border-l lg:border-linha lg:px-4 lg:first:border-l-0">
                <Icone size={34} strokeWidth={1.4} className="text-ambar" aria-hidden="true" />
                <p className="mt-4 font-display text-[15px] font-bold text-texto">{titulo}</p>
                <p className="mt-1.5 max-w-[11rem] text-[13px] leading-5 text-texto-2">{texto}</p>
              </li>
            ))}
          </ul>
        </section>

        <PlatformTour />

        <section id="recursos" aria-labelledby="recursos-titulo" className="scroll-mt-20 bg-texto px-5 py-24 text-tinta sm:px-8 lg:py-32">
          <div className="mx-auto grid max-w-7xl items-center gap-16 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <Eyebrow sobreClaro>Tudo em um só lugar</Eyebrow>
              <h2 id="recursos-titulo" className="max-w-md text-[30px] leading-[1.15] text-tinta sm:text-[42px]">Recursos pensados para a realidade da igreja</h2>
              <p className="mt-6 max-w-md text-[16px] leading-8 text-tinta-2">Do planejamento de cultos à comunicação com a igreja, o IGREJAQUA reúne o que você precisa de forma intuitiva e segura.</p>
              <ul className="mt-8 grid gap-x-8 gap-y-3.5 sm:grid-cols-2">
                {RECURSOS.map((item) => (
                  <li key={item} className="flex items-center gap-3 text-[15px] text-tinta"><Check size={16} strokeWidth={2.4} className="shrink-0 text-ambar-tinta" aria-hidden="true" />{item}</li>
                ))}
              </ul>
              <Link href="/cadastro" className="mt-10 inline-flex min-h-12 items-center gap-3 rounded-full border border-tinta/40 px-7 text-sm font-semibold text-tinta transition hover:border-tinta hover:bg-tinta/5">Começar agora<ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            <FeaturesCollage />
          </div>
        </section>

        <section id="planos" aria-labelledby="planos-titulo" className="scroll-mt-20 px-5 py-24 sm:px-8 lg:py-32">
          <div className="mx-auto grid max-w-7xl items-center gap-14 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <Eyebrow>Planos flexíveis</Eyebrow>
              <h2 id="planos-titulo" className="max-w-sm text-[30px] leading-[1.15] sm:text-[42px]">Escolha o plano ideal para a sua igreja</h2>
              <p className="mt-6 max-w-sm text-[16px] leading-8 text-texto-2">Planos mensais, sem burocracia.</p>
              <a href="#perguntas" className="mt-8 inline-flex min-h-12 items-center gap-3 rounded-full border border-borda px-7 text-sm font-semibold text-texto transition hover:border-ambar">Perguntas frequentes<ArrowRight size={16} aria-hidden="true" /></a>
            </div>
            <div className="grid gap-5 md:grid-cols-3">
              {PLANOS.map((plano) => (
                <article key={plano.nome} className={`relative flex flex-col rounded-2xl bg-papel p-6 text-tinta ${plano.destaque ? "ring-2 ring-ambar md:-my-4 md:py-10" : ""}`}>
                  {plano.destaque ? <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-ambar px-3 py-1 text-xs font-semibold text-sobre-ambar">Mais popular</span> : null}
                  <h3 className="text-center text-[20px] text-tinta">{plano.nome}</h3>
                  <p className="mt-1 text-center text-[13px] text-tinta-2">{plano.para}</p>
                  <p className="mt-6 text-center text-tinta"><span className="text-[15px] font-semibold">R$ </span><span className="font-display text-[40px] font-bold leading-none">{plano.preco}</span><span className="text-[14px] text-tinta-2">/mês</span></p>
                  <ul className="mt-6 flex-1 space-y-3">
                    {plano.itens.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 text-[14px] leading-5 text-tinta"><Check size={15} strokeWidth={2.4} className="mt-0.5 shrink-0 text-ambar-tinta" aria-hidden="true" />{item}</li>
                    ))}
                  </ul>
                  {plano.acao === "cadastro" ? (
                    <Link href="/cadastro" className={`mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-full text-sm font-semibold transition ${plano.destaque ? "bg-ambar text-sobre-ambar hover:bg-ambar-claro" : "border border-tinta/40 text-tinta hover:border-tinta hover:bg-tinta/5"}`}>Começar agora<ArrowRight size={15} aria-hidden="true" /></Link>
                  ) : site.contactEmail ? (
                    <a href={`mailto:${site.contactEmail}`} className="mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-tinta/40 text-sm font-semibold text-tinta transition hover:border-tinta hover:bg-tinta/5">Falar com um consultor<ArrowRight size={15} aria-hidden="true" /></a>
                  ) : (
                    <Link href="/cadastro" className="mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-tinta/40 text-sm font-semibold text-tinta transition hover:border-tinta hover:bg-tinta/5">Começar agora<ArrowRight size={15} aria-hidden="true" /></Link>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="perguntas" aria-labelledby="perguntas-titulo" className="scroll-mt-20 border-t border-linha bg-superficie px-5 py-24 sm:px-8 lg:py-32">
          <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <Eyebrow>Dúvidas</Eyebrow>
              <h2 id="perguntas-titulo" className="max-w-sm text-[30px] leading-[1.15] sm:text-[42px]">Perguntas frequentes</h2>
            </div>
            <div className="max-w-2xl divide-y divide-linha border-y border-linha">
              {PERGUNTAS.map(({ pergunta, resposta }) => (
                <details key={pergunta} name="perguntas" className="group">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-6 py-4 font-display text-[17px] font-bold text-texto marker:content-none [&::-webkit-details-marker]:hidden">
                    {pergunta}
                    <ChevronDown size={20} className="shrink-0 text-ambar-claro transition-transform duration-300 group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="pb-6 pr-10 text-[15px] leading-7 text-texto-2">{resposta}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section id="comecar" aria-labelledby="comecar-titulo" className="scroll-mt-20 brilho-ambar bg-superficie-2 px-5 py-16 sm:px-8 lg:py-20">
          <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
            <div className="flex items-center gap-5">
              <span className="hidden size-14 shrink-0 items-center justify-center rounded-2xl border border-linha bg-superficie text-ambar-claro sm:flex"><HandHeart size={26} aria-hidden="true" /></span>
              <div>
                <h2 id="comecar-titulo" className="text-[24px] leading-[1.2] sm:text-[30px]">Pronta para transformar a gestão da sua igreja?</h2>
                <p className="mt-2 max-w-xl text-[15px] leading-7 text-texto-2">Crie a conta, cadastre a igreja e convide a equipe. Nada vem preenchido: o que aparece no sistema é o que a sua igreja cadastrou.</p>
              </div>
            </div>
            <Link href="/cadastro" className={`${BOTAO_OURO} shrink-0`}>Testar gratuitamente<ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-linha bg-palco px-5 py-8 text-texto-2 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-5 sm:flex-row">
          <div className="flex items-center gap-3">
            <Logo size={22} decorative />
            <BrandName className="text-sm" />
          </div>
          <p className="text-center text-xs">© {year} IGREJAQUA. Todos os direitos reservados.</p>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
            <Link href="/privacidade" className="inline-flex min-h-8 items-center transition hover:text-texto">Privacidade</Link>
            <Link href="/termos" className="inline-flex min-h-8 items-center transition hover:text-texto">Termos</Link>
            <Link href="/login" className="inline-flex min-h-8 items-center transition hover:text-texto">Entrar</Link>
            {site.socials.length > 0 ? (
              <nav aria-label="Redes sociais"><ul className="flex gap-1">{site.socials.map((s) => (
                <li key={s.network}><a href={s.url} target="_blank" rel="noopener noreferrer" aria-label={`${s.label} (abre em nova aba)`} className="inline-flex size-11 items-center justify-center rounded-full border border-linha transition hover:border-ambar hover:text-ambar-claro"><SocialIcon network={s.network} /></a></li>
              ))}</ul></nav>
            ) : null}
          </div>
        </div>
      </footer>
    </div>
  );
}
