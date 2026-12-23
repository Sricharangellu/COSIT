"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { safeNext } from "@/lib/next-path";
import { parseForm, signInSchema, signUpSchema, type FormState } from "@/lib/validation";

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
  redirect(safeNext(formData.get("$next")) ?? "/app");
}

export async function signUp(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(signUpSchema, formData);
  if (parsed.error) return parsed.error;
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
    console.error("sign up failed", error.code);
    return { error: "We couldn't create your account. Please try again." };
  }
  // With email confirmation on (recommended), there is no session yet.
  if (!data.session) return { ok: true };
  redirect(next ?? "/app");
}
