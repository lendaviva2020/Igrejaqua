import { describe, expect, it } from "vitest";
import { applyResponse, percent } from "@/modules/engagement/math";

describe("applyResponse (resposta otimista)", () => {
  it("responder pela primeira vez soma no total escolhido", () => {
    expect(applyResponse({ going: 2, notGoing: 1, mine: null }, "going")).toEqual({ going: 3, notGoing: 1, mine: "going" });
  });
  it("trocar de resposta move a pessoa de um total para o outro", () => {
    expect(applyResponse({ going: 3, notGoing: 1, mine: "going" }, "not_going")).toEqual({ going: 2, notGoing: 2, mine: "not_going" });
  });
  it("desfazer tira a pessoa do total e nunca fica negativo", () => {
    expect(applyResponse({ going: 0, notGoing: 0, mine: "going" }, null)).toEqual({ going: 0, notGoing: 0, mine: null });
  });
});

describe("percent", () => {
  it("arredonda e protege divisão por zero", () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(5, 0)).toBe(0);
    expect(percent(9, 4)).toBe(100);
  });
});
