"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { requireUser } from "@/lib/auth";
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

export async function requestPasswordReset(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(forgotPasswordSchema, formData);
  if (parsed.error) return parsed.error;
  const supabase = await createClient();
  const origin = (await headers()).get("origin") ?? env.siteUrl();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${origin}/auth/confirm?next=/reset-password`,
  });
  // Same message whether the email exists or not, and whether or not sending failed.
  if (error) console.error("password reset request failed", error.code);
  return { ok: true, message: "If that email has an account, a reset link is on its way. Check your inbox." };
}

export async function updatePassword(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const parsed = parseForm(resetPasswordSchema, formData);
  if (parsed.error) return parsed.error;
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "weak_password") return { error: "Choose a stronger password." };
    if (error.code === "same_password") return { error: "Choose a password you haven't used here before." };
    console.error("password update failed", error.code);
    return { error: "We couldn't change your password. Request a new reset link and try again." };
  }
  const { error: signOutError } = await supabase.auth.signOut({ scope: "others" });
  if (signOutError) console.error("signing out other sessions failed", signOutError.code);
  redirect("/app");
}
