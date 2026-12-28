"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logError } from "@/lib/log";
import { requireUser } from "@/lib/auth";
import { ReadError, must } from "@/lib/query";
import { GmailAuthError, decryptToken, revokeToken } from "@/lib/gmail";
import type { ContactEmail } from "@/lib/gmail-parse";
import { SaveError, accessTokenFor, loadConnection, logEmailsFor } from "@/lib/gmail-sync";
import type { FormState } from "@/lib/validation";

const FIRST_SYNC_DAYS = 90;
const DAY = 86400;

function failure(e: unknown): FormState {
  const reference = logError("gmail", e);
  if (e instanceof ReadError) return { error: `We couldn't read your data. Please try again. Reference: ${reference}` };
  if (e instanceof SaveError) return { error: `We couldn't save your emails. Please try again. Reference: ${reference}` };
  return {
    error:
      e instanceof GmailAuthError
        ? "Google access expired. Disconnect and connect Gmail again."
        : "Gmail didn't respond. Try again in a minute.",
  };
}

/** Pulls emails exchanged with saved contacts and logs each one once as an "Email" activity. */
export async function syncGmail(): Promise<FormState> {
  const { supabase, user } = await requireUser();
  let conn, contacts;
  try {
    conn = await loadConnection(supabase, user.id);
    contacts = must(await supabase.from("contacts").select("id, email, company_id, full_name").not("email", "is", null));
  } catch (e) {
    return failure(e);
  }
  if (!conn) return { error: "Connect Gmail first." };
  if (!contacts.length) {
    return { error: "No contacts with an email yet. Open Contacts → Suggested from Gmail to add the people you email." };
  }

  const startedAt = new Date();
  // Re-scan a day of overlap so nothing at the boundary is missed; duplicates are ignored.
  const since = conn.last_synced_at
    ? new Date(conn.last_synced_at).getTime() / 1000 - DAY
    : startedAt.getTime() / 1000 - FIRST_SYNC_DAYS * DAY;

  let added = 0;
  try {
    added = await logEmailsFor(supabase, user.id, conn, await accessTokenFor(conn), contacts as ContactEmail[], since);
    const { error } = await supabase
      .from("gmail_connections")
      .update({ last_synced_at: startedAt.toISOString(), last_error: null })
      .eq("user_id", user.id);
    // The emails are saved. Without the time, the next sync only looks further back.
    if (error) logError("gmail sync time", error);
  } catch (e) {
    const { error } = await supabase
      .from("gmail_connections")
      .update({ last_error: e instanceof GmailAuthError ? "Google access expired. Reconnect Gmail." : "Last sync failed." })
      .eq("user_id", user.id);
    if (error) logError("gmail sync result", error);
    revalidatePath("/app", "layout");
    return failure(e);
  }

  revalidatePath("/app", "layout");
  return { ok: true, message: added === 1 ? "1 new email logged." : `${added} new emails logged.` };
}

const suggestionSchema = z.object({
  email: z.email().max(254).transform((v) => v.toLowerCase()),
  full_name: z.string().trim().min(1, "Name is required").max(120),
  title: z.string().trim().max(120).optional().transform((v) => v || null),
  company_name: z.string().trim().max(160).optional().transform((v) => v || null),
});

/**
 * Saves a suggested person as a contact (creating their company if new) and
 * immediately logs the last 90 days of email with them.
 */
export async function saveSuggestedContact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const field = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : undefined;
  };
  const parsed = suggestionSchema.safeParse({
    email: field("email"),
    full_name: field("full_name"),
    title: field("title"),
    company_name: field("company_name"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the details and try again." };
  const { email, full_name, title, company_name } = parsed.data;

  const { data: dupe, error: unread } = await supabase.from("contacts").select("id").ilike("email", email).limit(1);
  if (unread) return failure(new ReadError(unread));
  if (dupe?.length) return { error: "You already have a contact with that email." };

  let companyId: string | null = null;
  if (company_name) {
    const { data: found, error: unread } = await supabase.from("companies").select("id").ilike("name", company_name).limit(1);
    if (unread) return failure(new ReadError(unread));
    if (found?.length) {
      companyId = found[0]!.id;
    } else {
      const { data: created, error } = await supabase
        .from("companies")
        .insert({ name: company_name, kind: "vendor", website: `https://${email.split("@")[1]}`, user_id: user.id })
        .select("id")
        .single();
      if (error) return { error: `Couldn't save the company. Try again. Reference: ${logError("gmail new contact", error)}` };
      companyId = created.id;
    }
  }

  const { data: contact, error } = await supabase
    .from("contacts")
    .insert({ full_name, email, title, company_id: companyId, user_id: user.id })
    .select("id, email, company_id, full_name")
    .single();
  if (error) return { error: `Couldn't save the contact. Try again. Reference: ${logError("gmail new contact", error)}` };

  let logged = 0;
  let missed = "";
  try {
    const conn = await loadConnection(supabase, user.id);
    const since = Date.now() / 1000 - FIRST_SYNC_DAYS * DAY;
    if (conn) logged = await logEmailsFor(supabase, user.id, conn, await accessTokenFor(conn), [contact as ContactEmail], since);
  } catch (e) {
    missed = ` Their emails could not be logged. To try again, delete the contact and save it from here once more. Reference: ${logError("gmail new contact", e)}`;
  }

  revalidatePath("/app", "layout");
  return {
    ok: true,
    message: `${full_name} saved${logged ? ` with ${logged} email${logged === 1 ? "" : "s"} logged` : ""}.${missed}`,
  };
}

/** Revokes the Google grant and deletes the stored token. Already-logged emails stay as activities. */
export async function disconnectGmail(): Promise<FormState> {
  const { supabase, user } = await requireUser();
  let confirmed = true;
  try {
    const conn = await loadConnection(supabase, user.id);
    if (conn) {
      try {
        confirmed = await revokeToken(decryptToken(conn.refresh_token_enc));
      } catch {
        // The token cannot be read. The row is deleted regardless, so the app can no longer use it.
        confirmed = false;
      }
      const { error } = await supabase.from("gmail_connections").delete().eq("user_id", user.id);
      if (error) return { error: `Gmail is still connected here. Please try again. Reference: ${logError("gmail disconnect", error)}` };
    }
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/app", "layout");
  // The card with the button is gone after this, so the page shows the result.
  redirect(`/app/settings?gmail=${confirmed ? "disconnected" : "unconfirmed"}`);
}

export type SuggestionsResult =
  | { ok: true; suggestions: import("@/lib/gmail-parse").ContactSuggestion[] }
  | { ok: false; error: string; notConnected?: boolean };

/** Scans the last 90 days of Gmail for people who aren't contacts yet. Results are not stored. */
export async function loadSuggestions(): Promise<SuggestionsResult> {
  const { supabase, user } = await requireUser();
  let conn;
  try {
    conn = await loadConnection(supabase, user.id);
  } catch (e) {
    return { ok: false, error: failure(e).error! };
  }
  if (!conn) return { ok: false, notConnected: true, error: "Connect Gmail on your Profile page to see suggestions." };
  try {
    const { contactSuggestions } = await import("@/lib/gmail-sync");
    const suggestions = await contactSuggestions(supabase, conn);
    const { error } = await supabase
      .from("gmail_connections")
      .update({ last_scanned_at: new Date().toISOString() })
      .eq("user_id", user.id);
    if (error) logError("gmail scan time", error);
    return { ok: true, suggestions };
  } catch (e) {
    const f = failure(e);
    return { ok: false, error: f.error ?? "Gmail didn't respond." };
  }
}
