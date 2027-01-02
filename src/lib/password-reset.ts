import { createClient } from "@supabase/supabase-js";
import { codeOf, logError, signInDown } from "@/lib/log";
import { env } from "@/lib/env";
import type { RecoveryTokens } from "@/lib/recovery-link";

/**
 * A client of its own for password resets. The app's usual client uses PKCE, whose links only work in the browser that
 * asked for them; people often open the email in another one. This client also keeps its session out of the
 * cookies, so following a reset link, or checking a password, never logs anyone in to the app.
 */
export const cookielessClient = (patience?: (url: string) => number) =>
  createClient(env.supabaseUrl(), env.supabaseAnonKey(), {
    // How many milliseconds a call may take, where the caller has to answer in time itself.
    ...(patience && { global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(patience(String(url))) }) } }),
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

/** Emails a link to /reset-password. Changes nothing about the account. */
export async function sendResetLink(email: string, origin: string) {
  const { error } = await cookielessClient().auth.resetPasswordForEmail(email, { redirectTo: `${origin}/reset-password` });
  return error?.code;
}

/** Sets the password of the account the link was sent to, then ends all its sessions, including the link's own. */
export async function setNewPassword(tokens: RecoveryTokens, password: string) {
  const { auth } = cookielessClient();
  const { error: linkError } = await auth.setSession(tokens);
  if (linkError) return signInDown(linkError) ? codeOf(linkError) : "link_expired";
  const { error } = await auth.updateUser({ password });
  if (error) return codeOf(error);
  const { error: signOutError } = await auth.signOut({ scope: "global" });
  if (signOutError) logError("sign out other sessions", signOutError);
}
