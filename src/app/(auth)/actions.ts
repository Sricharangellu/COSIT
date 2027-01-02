"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { tooManyTries } from "@/lib/auth-limit";
import { logError } from "@/lib/log";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { safeNext } from "@/lib/next-path";
import { sendResetLink, setNewPassword } from "@/lib/password-reset";
import {
  forgotPasswordSchema,
  parseForm,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
  type FormState,
} from "@/lib/validation";

export async function signIn(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(signInSchema, formData);
  if (parsed.error) return parsed.error;
  const refused = await tooManyTries("sign_in", parsed.data.email);
  if (refused) return refused;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (error.code === "email_not_confirmed") return { error: "Confirm your email first. Check your inbox for the link we sent." };
    // Same message whether the email exists or not. Supabase reports a blocked account without checking the password.
    if (error.code === "invalid_credentials" || error.code === "user_banned") return { error: "Email or password is incorrect." };
    logError("sign in", error);
    return { error: "Sign-in isn't working right now. Wait a few minutes, then try again." };
  }
  redirect(safeNext(formData.get("$next")) ?? "/app");
}

export async function signUp(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(signUpSchema, formData);
  if (parsed.error) return parsed.error;
  const refused = await tooManyTries("sign_up", parsed.data.email);
  if (refused) return refused;
  const supabase = await createClient();
  const origin = (await headers()).get("origin") ?? env.siteUrl();
  const next = safeNext(formData.get("$next"));
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.full_name },
      emailRedirectTo: `${origin}/auth/confirm${next ? `?next=${encodeURIComponent(next)}` : ""}`,
    },
  });
  if (error) {
    if (error.code === "weak_password") return { error: "Choose a stronger password." };
    logError("sign up", error);
    return { error: "We couldn't create your account. Please try again." };
  }
  // With email confirmation on (recommended), there is no session yet.
  if (!data.session) return { ok: true };
  redirect(next ?? "/app");
}

/** Only sends an email. The password changes in updatePassword, after the link has been opened. */
export async function requestPasswordReset(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(forgotPasswordSchema, formData);
  if (parsed.error) return parsed.error;
  const refused = await tooManyTries("reset", parsed.data.email);
  if (refused) return refused;
  const origin = (await headers()).get("origin") ?? env.siteUrl();
  const failure = await sendResetLink(parsed.data.email, origin);
  // Same message whether the email exists or not, and whether or not sending failed: Supabase's "too soon" answer
  // is only given for real accounts, so showing it would reveal who has one.
  if (failure) logError("password reset request", failure);
  return {
    ok: true,
    message:
      "If that email has an account, a reset link is on its way. Use the newest email, and wait a minute before asking again.",
  };
}

/** The link's own session is the authorization here, so this works without being logged in. */
export async function updatePassword(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(resetPasswordSchema, formData);
  if (parsed.error) return parsed.error;
  const refused = await tooManyTries("reset_link", null);
  if (refused) return refused;
  const { password, access_token, refresh_token } = parsed.data;
  const failure = await setNewPassword({ access_token, refresh_token }, password);
  if (!failure) return { ok: true };
  if (failure === "link_expired") return { error: "This link has expired.", linkExpired: true };
  if (failure === "weak_password") return { error: "Choose a stronger password." };
  if (failure === "same_password") return { error: "Choose a password you haven't used here before." };
  logError("password update", failure);
  return { error: "We couldn't change your password. Please try again." };
}
