import { describe, expect, it } from "vitest";
import type { AuthContext } from "@/lib/permissions/capabilities";
import { canSeeAvailability, canSeeMinistry, isChurchStaff } from "@/lib/permissions/visibility";

const M1 = "11111111-1111-4111-8111-111111111111";
const M2 = "22222222-2222-4222-8222-222222222222";
const ctx = (role: AuthContext["role"], ministries: Record<string, []> = {}): Pick<AuthContext, "role" | "ministryPermissions"> => ({ role, ministryPermissions: ministries });

describe("visibilidade do membro comum", () => {
  it("administração e liderança veem todos os ministérios", () => {
    expect(isChurchStaff(ctx("admin"))).toBe(true);
    expect(canSeeMinistry(ctx("leader"), M2)).toBe(true);
  });
  it("membro vê só os ministérios em que serve", () => {
    const m = ctx("member", { [M1]: [] });
    expect(canSeeMinistry(m, M1)).toBe(true);
    expect(canSeeMinistry(m, M2)).toBe(false);
  });
  it("não confunde propriedades herdadas com ministério", () => {
    expect(canSeeMinistry(ctx("member"), "toString")).toBe(false);
  });
  it("Disponibilidade só para quem pode ser escalado ou para a liderança", () => {
    expect(canSeeAvailability(ctx("member"))).toBe(false);
    expect(canSeeAvailability(ctx("member", { [M1]: [] }))).toBe(true);
    expect(canSeeAvailability(ctx("leader"))).toBe(true);
  });
});
