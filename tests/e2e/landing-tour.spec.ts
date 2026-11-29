import { expect, test } from "@playwright/test";

const TITULOS = ["Pessoas e ministérios", "Escalas sem confusão", "Louvor organizado", "Comunidade conectada"] as const;

test.describe("landing: tour 3D com rolagem", () => {
  test("a rolagem troca a camada em destaque e os botões levam até ela", async ({ page }) => {
    await page.goto("/");
    const secao = page.locator("#plataforma");
    // Começo exato da seção (respeita o scroll-margin do cabeçalho): progresso 0, primeira camada ativa.
    await secao.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await expect(page.getByRole("heading", { level: 2, name: /caminhar em unidade/ })).toBeVisible();

    // Mobile mostra os botões de ícone (nome acessível = título); computador mostra a lista com texto.
    const botao = (titulo: string) => page.getByRole("button", { name: titulo, exact: true }).filter({ visible: true });
    await expect(botao(TITULOS[0])).toHaveAttribute("aria-current", "true");

    await botao(TITULOS[2]).click();
    await expect(botao(TITULOS[2])).toHaveAttribute("aria-current", "true");
    await expect(botao(TITULOS[0])).not.toHaveAttribute("aria-current", "true");

    // A pilha 3D é decorativa: oculta de leitores de tela, com descrição na legenda.
    await expect(secao.locator(".cena3d")).toHaveAttribute("aria-hidden", "true");
    await expect(secao.getByText(/quatro camadas da plataforma/)).toBeAttached();

    // O progresso chega à seção como variável CSS (sem re-render por quadro).
    const progresso = await secao.evaluate((el) => Number.parseFloat(el.style.getPropertyValue("--p")));
    expect(progresso).toBeGreaterThan(0.4);
    expect(progresso).toBeLessThan(0.7);

    // Sem estouro horizontal em nenhuma etapa.
    const larguraExcedente = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(larguraExcedente).toBeLessThanOrEqual(0);
  });

  test("com reduzir movimento a seção é uma página comum, sem painel fixo", async ({ browser }) => {
    const contexto = await browser.newContext({ reducedMotion: "reduce" });
    const page = await contexto.newPage();
    await page.goto("/");
    const secao = page.locator("#plataforma");
    await expect(secao.locator(".tour3d__painel")).toHaveCSS("position", "static");
    for (const titulo of TITULOS) await expect(secao.getByText(titulo, { exact: true }).first()).toBeVisible();
    await expect(secao.getByRole("button")).toHaveCount(0);
    await contexto.close();
  });
});
