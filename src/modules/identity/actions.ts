"use server";

import { appUrlOrNull } from "@/lib/app-url.server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { CHURCH_COOKIE } from "@/lib/auth/context";
import { fail, ok, zodFieldErrors, type Result } from "@/lib/result";
import { allow, clientFingerprint } from "@/lib/security/rate-limit";
import { safeNextPath } from "@/lib/security/safe-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { siteConfig } from "@/lib/site";
import { GoogleSignInSchema, NewPasswordSchema, ResetRequestSchema, SetIntentSchema, SignInSchema, SignUpSchema, type SignupIntent } from "./schemas";

const URL_NOT_CONFIGURED = "O endereço público do sistema não está configurado. Tente mais tarde ou avise a liderança.";

export async function signInAction(input: unknown): Promise<Result<{ redirectTo: string }>> {
  const parsed = SignInSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dados inválidos.", zodFieldErrors(parsed.error.issues));
  const fp = await clientFingerprint();
  if (!(await allow(`login:${fp}:${parsed.data.email}`, 5, 60))) return fail("RATE_LIMITED", "Muitas tentativas. Aguarde um minuto.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
  // Mensagem única: não revela se o e-mail existe.
  if (error) return fail("UNAUTHENTICATED", "E-mail ou senha incorretos.");
  return ok({ redirectTo: safeNextPath(parsed.data.next) });
}

export async function signUpAction(input: unknown): Promise<Result<{ needsEmailConfirmation: true }>> {
  const parsed = SignUpSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dados inválidos.", zodFieldErrors(parsed.error.issues));
  const fp = await clientFingerprint();
  if (!(await allow(`signup:${fp}`, 5, 3600))) return fail("RATE_LIMITED", "Muitas tentativas. Tente mais tarde.");
  // `next` leva a pessoa de volta ao link da igreja (ex.: /entrar/<código>) depois de confirmar o e-mail.
  const emailRedirectTo = await appUrlOrNull(`/callback?next=${encodeURIComponent(safeNextPath(parsed.data.next, "/selecionar-igreja"))}`);
  if (emailRedirectTo === null) return fail("UNAVAILABLE", URL_NOT_CONFIGURED);
  const supabase = await createSupabaseServerClient();
  // Cadastro novo nunca herda a sessão de outra conta aberta neste navegador (ex.: a administração testando o
  // link de convite). Sem isso a pessoa continuaria navegando como a conta anterior. Só este aparelho.
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(CHURCH_COOKIE);
  const { error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName, intent: parsed.data.intent },
      emailRedirectTo,
    },
  });
  // Senha recusada pela política do Supabase: avisar (não revela nada sobre o e-mail).
  if (error?.code === "weak_password") {
    return fail("VALIDATION", "Senha fraca: use letra minúscula, letra maiúscula, número e símbolo.", {
      password: ["Use letra minúscula, letra maiúscula, número e símbolo"],
    });
  }
  if (error && error.status !== 422) return fail("INTERNAL", "Não foi possível criar a conta agora.");
  // Resposta idêntica exista ou não o e-mail (anti-enumeração).
  return ok({ needsEmailConfirmation: true });
}

export async function requestPasswordResetAction(input: unknown): Promise<Result<{ sent: true }>> {
  const parsed = ResetRequestSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "E-mail inválido.", zodFieldErrors(parsed.error.issues));
  const fp = await clientFingerprint();
  if (!(await allow(`reset:${fp}`, 3, 3600))) return fail("RATE_LIMITED", "Muitas tentativas. Tente mais tarde.");
  const redirectTo = await appUrlOrNull("/callback?next=/redefinir-senha");
  if (redirectTo === null) return fail("UNAVAILABLE", URL_NOT_CONFIGURED);
  const supabase = await createSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo });
  return ok({ sent: true });
}

/** Inicia o OAuth (PKCE) com o Google; só escopos mínimos. Retorna a URL do provedor para o cliente navegar. */
export async function signInWithGoogleAction(input: unknown): Promise<Result<{ url: string }>> {
  const parsed = GoogleSignInSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dados inválidos.");
  if (!siteConfig().googleLogin) return fail("UNAVAILABLE", "Entrada com Google ainda não está ativada.");
  const fp = await clientFingerprint();
  if (!(await allow(`oauth:${fp}`, 10, 600))) return fail("RATE_LIMITED", "Muitas tentativas. Aguarde alguns minutos.");
  const next = encodeURIComponent(safeNextPath(parsed.data.next));
  const redirectTo = await appUrlOrNull(`/callback?next=${next}`);
  if (redirectTo === null) return fail("UNAVAILABLE", URL_NOT_CONFIGURED);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo, scopes: "openid email profile", skipBrowserRedirect: true },
  });
  if (error || !data.url) return fail("UNAVAILABLE", "Não foi possível iniciar a entrada com Google.");
  return ok({ url: data.url });
}

/** Guarda o caminho escolhido (liderança × membro) para quem entrou antes de existir a pergunta. Só afeta telas. */
export async function setSignupIntentAction(input: unknown): Promise<Result<{ intent: SignupIntent }>> {
  const parsed = SetIntentSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Opção inválida.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ data: { intent: parsed.data.intent } });
  if (error) return fail("INTERNAL", "Não foi possível salvar sua escolha agora.");
  return ok({ intent: parsed.data.intent });
}

/** Define nova senha na sessão de recuperação/login e encerra as outras sessões. */
export async function updatePasswordAction(input: unknown): Promise<Result<{ updated: true }>> {
  const parsed = NewPasswordSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dados inválidos.", zodFieldErrors(parsed.error.issues));
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail("UNAUTHENTICATED", "Link expirado. Solicite uma nova recuperação.");
  if (!(await allow(`newpass:${auth.user.id}`, 5, 3600))) return fail("RATE_LIMITED", "Muitas tentativas. Tente mais tarde.");
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return fail("RULE_VIOLATION", "Não foi possível alterar a senha. Escolha uma senha diferente da atual.");
  await supabase.auth.signOut({ scope: "others" });
  return ok({ updated: true });
}

export async function signOutAction(): Promise<never> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  (await cookies()).delete(CHURCH_COOKIE);
  redirect("/login");
}

/**
 * "Não é você?": encerra a sessão deste aparelho e volta ao login, retornando depois ao mesmo caminho interno
 * (ex.: o link de convite). O destino passa pelo filtro anti open-redirect.
 */
export async function switchAccountAction(formData: FormData): Promise<never> {
  const raw = formData.get("next");
  const next = safeNextPath(typeof raw === "string" ? raw : null, "/selecionar-igreja");
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(CHURCH_COOKIE);
  redirect(`/login?next=${encodeURIComponent(next)}`);
}
