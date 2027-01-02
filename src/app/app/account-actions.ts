"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { tooManyTries } from "@/lib/auth-limit";
import { env } from "@/lib/env";
import { decryptToken, revokeToken } from "@/lib/gmail";
import { loadConnection } from "@/lib/gmail-sync";
import { logError } from "@/lib/log";
import { cookielessClient } from "@/lib/password-reset";
import { changePasswordSchema, deleteAccountSchema, parseForm, type FormState } from "@/lib/validation";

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

const UNCHANGED = "Nothing was deleted.";
const support = () => (env.supportEmail() ? `Write to ${env.supportEmail()} from the email address of your account, and we will sort it out with you.` : "Write to us, and we will sort it out with you.");

/** Answers of delete_my_account() after which nothing was deleted for certain. */
const refusal = (code: string): FormState | undefined => {
  if (code === "CD001") return { error: `${UNCHANGED} This account belongs, or once belonged, to a company's workspace, whose records need a closer look first. ${support()}` };
  if (code === "CD002") return { error: `${UNCHANGED} This account has a second sign-in step. ${support()}` };
  if (code === "28000") return { error: `${UNCHANGED} Type your password again.` };
  // Something else was being saved, or it took too long. The database undid everything.
  if (["40P01", "55P03", "57014"].includes(code)) return { error: `${UNCHANGED} COSIT was busy with your records. Wait a minute, then try again. If this happens twice: ${support()}` };
};

/** Deletes the account for good. The database decides and does it in one step: delete_my_account() in supabase/migrations. */
export async function deleteAccount(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(deleteAccountSchema, formData);
  if (parsed.error) return parsed.error;
  const refused = await tooManyTries("password", user.id);
  if (refused) return refused;

  // Deleting returns the Gmail token. This one is for the case that the answer gets lost.
  const tokens = new Set<string>();
  let unread = false;
  try {
    const connection = await loadConnection(supabase, user.id);
    if (connection) tokens.add(connection.refresh_token_enc);
  } catch (error) {
    unread = true;
    logError("account deletion", error);
  }

  // Checking, deleting and telling Google must fit into the 60 seconds of the Settings page. The database stops by itself after 20.
  const check = cookielessClient((url) => (url.includes("/rest/") ? 25_000 : 8_000));
  const { error: checkError } = await check.auth.signInWithPassword({ email: user.email ?? "", password: parsed.data.account_password });
  if (checkError?.code === "invalid_credentials") return { error: "That isn't your password.", fieldErrors: { account_password: "That isn't your password." } };
  if (checkError?.code === "over_request_rate_limit") return { error: "Too many tries. Wait a few minutes, then try again." };
  if (checkError) return { error: `${UNCHANGED} Please try again. Reference: ${logError("account deletion", checkError)}` };

  const { data: token, error } = await check.rpc("delete_my_account");
  if (typeof token === "string") tokens.add(token);
  if (error && error.code !== "CD003") {
    let answer = refusal(error.code);
    // Nobody knows, or the session has ended. Both can mean that the account was deleted, also from another tab.
    if (!answer || error.code === "28000") {
      const { data, error: lookup } = await check.auth.getUser();
      if (lookup?.code === "user_not_found") answer = undefined;
      else if (!answer) {
        const reference = logError("account deletion", error);
        answer = data.user
          ? { error: `Your account is not deleted so far. Wait a minute, reload this page, then try again. Reference: ${reference}` }
          : { error: `We couldn't confirm whether your account is deleted. Wait a minute, then reload this page. If you have to log in and can't, it is deleted. Reference: ${reference}` };
      }
    }
    if (answer) {
      const { error: leftOpen } = await check.auth.signOut({ scope: "local" }); // the session the check opened
      if (leftOpen) logError("sign out other sessions", leftOpen);
      return answer;
    }
  }

  // Only now, because Gmail has to keep working for an account that stays.
  const ended = await Promise.all(
    [...tokens].map(async (sealed) => {
      try {
        return await revokeToken(decryptToken(sealed));
      } catch {
        return false; // The token cannot be read. COSIT's copy is gone either way.
      }
    }),
  );
  await supabase.auth.signOut({ scope: "local" }); // Removes the cookies. The session itself went with the account.
  redirect(`/login?deleted=${ended.every(Boolean) && (tokens.size || !unread) ? "1" : "gmail"}`);
}
