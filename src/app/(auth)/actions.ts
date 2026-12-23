"use server";

import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { RECOVERY_COOKIE } from "@/lib/recovery";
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

export async function requestPasswordReset(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(forgotPasswordSchema, formData);
  if (parsed.error) return parsed.error;
  const supabase = await createClient();
  // The configured site URL, not the request's Origin header, decides where the emailed link goes.
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${env.siteUrl()}/auth/recovery`,
  });
  // Same answer whether or not the account exists.
  if (error) console.error("password reset request failed", error.code);
  return { ok: true, message: "If that email has an account, a reset link is on its way." };
}

export async function updatePassword(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(resetPasswordSchema, formData);
  if (parsed.error) return parsed.error;
  const cookieStore = await cookies();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user || !cookieStore.has(RECOVERY_COOKIE)) {
    return { error: "This reset session has expired. Request a new link." };
  }
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "weak_password") return { error: "Choose a stronger password." };
    if (error.code === "same_password") return { error: "Choose a password you haven't used here." };
    console.error("password update failed", error.code);
    return { error: "We couldn't update your password. Please try again." };
  }
  cookieStore.delete(RECOVERY_COOKIE);
  await supabase.auth.signOut({ scope: "others" });
  redirect("/app");
}
