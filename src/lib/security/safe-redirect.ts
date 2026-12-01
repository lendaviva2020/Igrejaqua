/** Anti open-redirect (SECURITY §1): só caminhos internos absolutos, sem "//" nem esquemas. */
export function safeNextPath(candidate: string | null | undefined, fallback = "/dashboard"): string {
  if (!candidate) return fallback;
  if (!candidate.startsWith("/") || candidate.startsWith("//") || candidate.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(candidate)) return fallback;
  try {
    const url = new URL(candidate, "http://local.invalid");
    if (url.origin !== "http://local.invalid") return fallback;
    const path = url.pathname + url.search;
    // A normalização pode GERAR "//host" a partir de segmentos de ponto ("/.//evil.com" → "//evil.com"),
    // que o navegador trata como outro site (RT-002): confere de novo o resultado final.
    if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return fallback;
    return path;
  } catch {
    return fallback;
  }
}
