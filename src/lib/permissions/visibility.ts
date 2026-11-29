import type { AuthContext } from "./capabilities";

/**
 * O que o membro comum enxerga (decisão do responsável, 2026-11-29). O banco aplica as mesmas regras por RLS
 * (migration 20261129000300); aqui só decidimos o que mostrar.
 */

/** Administração e liderança veem todos os ministérios e células. */
export function isChurchStaff(ctx: Pick<AuthContext, "role">): boolean {
  return ctx.role === "admin" || ctx.role === "leader";
}

/** Serve em ao menos um ministério (as chaves de `ministryPermissions` são os ministérios ativos da pessoa). */
export function servesInMinistry(ctx: Pick<AuthContext, "ministryPermissions">): boolean {
  return Object.keys(ctx.ministryPermissions).length > 0;
}

/** Ministérios que a pessoa pode abrir: todos para a liderança; só os dela para os demais. */
export function canSeeMinistry(ctx: Pick<AuthContext, "role" | "ministryPermissions">, ministryId: string): boolean {
  return isChurchStaff(ctx) || Object.hasOwn(ctx.ministryPermissions, ministryId);
}

/** Disponibilidade só faz sentido para quem pode ser escalado (ou para a liderança, que também serve). */
export function canSeeAvailability(ctx: Pick<AuthContext, "role" | "ministryPermissions">): boolean {
  return isChurchStaff(ctx) || servesInMinistry(ctx);
}
