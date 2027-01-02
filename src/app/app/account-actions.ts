"use server";

import { requireUser } from "@/lib/auth";
import { tooManyTries } from "@/lib/auth-limit";
import { logError } from "@/lib/log";
import { cookielessClient } from "@/lib/password-reset";
import { changePasswordSchema, parseForm, type FormState } from "@/lib/validation";

const wrongPassword: FormState = { error: "That isn't your current password.", fieldErrors: { current_password: "That isn't your current password." } };

// Until the database checks the session itself, an access token that was already handed out works until it expires.
const SIGNED_OUT = "Your other devices are signed out. In rare cases, access can last up to an hour.";

/** Needs the current password, so that an open browser alone is not enough. Ends the person's other sessions. */
export async function changePassword(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(changePasswordSchema, formData);
  if (parsed.error) return parsed.error;
  const refused = await tooManyTries("password", user.id);
  if (refused) return refused;
  const { current_password, password } = parsed.data;

  // Supabase only checks the current password if a setting in its dashboard is on, so check it here as well.
  const check = cookielessClient();
  const { error: checkError } = await check.auth.signInWithPassword({ email: user.email ?? "", password: current_password });
  if (checkError?.code === "invalid_credentials") return wrongPassword;
  if (checkError) return notChanged(checkError);

  const { error } = await supabase.auth.updateUser({ password, current_password });
  if (error) {
    const { error: leftOpen } = await check.auth.signOut({ scope: "local" }); // the session the check opened
    if (leftOpen) logError("sign out other sessions", leftOpen);
    if (error.code === "weak_password") return { error: "Choose a stronger password." };
    if (error.code === "same_password") return { error: "Choose a password that is different from the current one." };
    return notChanged(error);
  }
  // Supabase should have done this already. It also ends the check's session.
  const { error: signOutError } = await supabase.auth.signOut({ scope: "others" });
  if (signOutError) {
    logError("sign out other sessions", signOutError);
    return { ok: true, message: "Password changed. We couldn't confirm that your other devices are signed out. Use “Sign out other devices” below." };
  }
  return { ok: true, message: `Password changed. ${SIGNED_OUT}` };
}

function notChanged(error: { code?: string }): FormState {
  if (error.code === "over_request_rate_limit") return { error: "Too many tries. Wait a few minutes, then try again." };
  logError("password update", error);
  return { error: "We couldn't change your password. Please try again." };
}

/** Ends every session of the person except this one. Their refresh tokens stop working at once; an access token lasts until it expires. */
export async function signOutOtherDevices(): Promise<FormState> {
  const { supabase } = await requireUser();
  const { error } = await supabase.auth.signOut({ scope: "others" });
  if (!error) return { ok: true, message: SIGNED_OUT };
  logError("sign out other sessions", error);
  return { error: "We couldn't sign out your other devices. Please try again." };
}
