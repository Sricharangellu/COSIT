"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { sendResetLink, setNewPassword } from "@/lib/password-reset";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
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
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Same message whether the email exists or not.
    return {
      error:
        error.code === "email_not_confirmed"
          ? "Confirm your email first. Check your inbox for the link we sent."
          : "Email or password is incorrect.",
    };
  }
  redirect("/app");
}

export async function signUp(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(signUpSchema, formData);
  if (parsed.error) return parsed.error;
  const supabase = await createClient();
  const origin = (await headers()).get("origin") ?? env.siteUrl();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.full_name },
      emailRedirectTo: `${origin}/auth/confirm`,
    },
  });
  if (error) {
    if (error.code === "weak_password") return { error: "Choose a stronger password." };
    console.error("sign up failed", error.code);
    return { error: "We couldn't create your account. Please try again." };
  }
  // With email confirmation on (recommended), there is no session yet.
  if (!data.session) return { ok: true };
  redirect("/app");
}

/** Only sends an email. The password changes in updatePassword, after the link has been opened. */
export async function requestPasswordReset(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(forgotPasswordSchema, formData);
  if (parsed.error) return parsed.error;
  const origin = (await headers()).get("origin") ?? env.siteUrl();
  const failure = await sendResetLink(parsed.data.email, origin);
  // Same message whether the email exists or not, and whether or not sending failed: Supabase's "too soon" answer
  // is only given for real accounts, so showing it would reveal who has one.
  if (failure) console.error("password reset request failed", failure);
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
  const { password, access_token, refresh_token } = parsed.data;
  const failure = await setNewPassword({ access_token, refresh_token }, password);
  if (!failure) return { ok: true };
  if (failure === "link_expired") return { error: "This link has expired.", linkExpired: true };
  if (failure === "weak_password") return { error: "Choose a stronger password." };
  if (failure === "same_password") return { error: "Choose a password you haven't used here before." };
  console.error("password update failed", failure);
  return { error: "We couldn't change your password. Please try again." };
}
