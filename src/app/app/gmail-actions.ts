"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logError } from "@/lib/log";
import { requireUser } from "@/lib/auth";
import { ReadError } from "@/lib/query";
import { GmailAuthError, GmailLimitError, decryptToken, revokeToken } from "@/lib/gmail";
import { all } from "./_components/search-data";
import { SaveError, accessTokenFor, loadConnection, logEmailsFor, type SyncContact } from "@/lib/gmail-sync";
import { mergeChecks, siteOfWebsite, type SavedCompany, type SavedContact, type Suggestion } from "@/lib/recruiters";
import { STORED_SUGGESTION, keptSince, toSuggestion, type StoredSuggestion } from "@/lib/gmail-suggestion-view";
import type { FormState } from "@/lib/validation";
import { parsePeriod, periodInstants } from "@/lib/activity-period";
import { getTimeZone } from "@/lib/request-timezone";
import { storePageFilter } from "./_components/page-filter";

function failure(e: unknown): FormState {
  const reference = logError("gmail", e);
  if (e instanceof ReadError) return { error: `We couldn't read your data. Please try again. Reference: ${reference}` };
  if (e instanceof SaveError) return { error: `We couldn't save your emails. Please try again. Reference: ${reference}` };
  if (e instanceof GmailLimitError) return { error: "Google limits how much COSIT can read per minute. Wait a minute, then try again." };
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
  const startedAt = Date.now();
  let conn, contacts;
  try {
    conn = await loadConnection(supabase, user.id);
    contacts = await all<SyncContact>((from, to) =>
      supabase.from("contacts").select("id, email, company_id, full_name, gmail_read_at").not("email", "is", null).order("created_at").order("id").range(from, to),
    );
  } catch (e) {
    return failure(e);
  }
  if (!conn) return { error: "Connect Gmail first." };
  if (!contacts.length) {
    return { error: "No contacts with an email yet. Open Contacts → Suggested from Gmail to add the people you email." };
  }

  let result;
  try {
    result = await logEmailsFor(supabase, user.id, conn, await accessTokenFor(conn), contacts, startedAt);
    // While emails remain, the old time stays.
    const time = result.readUntil === null ? {} : { last_synced_at: new Date(result.readUntil).toISOString() };
    const { error } = await supabase.from("gmail_connections").update({ ...time, last_error: null }).eq("user_id", user.id).eq("google_email", conn.google_email);
    // The emails are saved. Only the time shown on the Settings page is old.
    if (error) logError("gmail sync time", error);
    const old = await supabase.from("gmail_suggestions").delete().eq("user_id", user.id).lt("processed_at", keptSince(startedAt));
    if (old.error) logError("gmail sync result", old.error);
  } catch (e) {
    const { error } = await supabase
      .from("gmail_connections")
      .update({ last_error: e instanceof GmailAuthError ? "Google access expired. Reconnect Gmail." : "Last sync failed." })
      .eq("user_id", user.id)
      .eq("google_email", conn.google_email);
    if (error) logError("gmail sync result", error);
    revalidatePath("/app", "layout");
    return failure(e);
  }

  revalidatePath("/app", "layout");
  const { added, readUntil } = result;
  const message = added === 1 ? "1 new email logged." : `${added} new emails logged.`;
  return { ok: true, message: readUntil === null ? `${message} Not everything is read yet. Press Sync now again in a minute to continue.` : message };
}

/** Text for ilike that matches only itself: % and _ are wildcards there. */
const exact = (v: string) => v.replace(/[%_\\]/g, (m) => `\\${m}`);

const suggestionSchema = z.object({
  email: z.email().max(254).transform((v) => v.toLowerCase()),
  full_name: z.string().trim().min(1, "Name is required").max(120),
  title: z.string().trim().max(120).optional().transform((v) => v || null),
  phone: z.string().trim().max(40, "The phone number is too long").optional().transform((v) => v || null),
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
    phone: field("phone"),
    company_name: field("company_name"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the details and try again." };
  const { email, full_name, title, phone, company_name } = parsed.data;

  const { data: dupe, error: unread } = await supabase.from("contacts").select("id").ilike("email", exact(email)).limit(1);
  if (unread) return failure(new ReadError(unread));
  if (dupe?.length) return { error: "You already have a contact with that email." };

  let companyId: string | null = null;
  let archived = "";
  if (company_name) {
    const { data: found, error: unread } = await supabase.from("companies").select("id, name, archived_at").ilike("name", exact(company_name)).order("archived_at", { nullsFirst: true }).limit(1);
    if (unread) return failure(new ReadError(unread));
    if (found?.length) {
      // One in use comes first. An archived one is still better than none, and the same name cannot be added again.
      companyId = found[0]!.id;
      if (found[0]!.archived_at) archived = ` Their company, ${found[0]!.name}, is archived and stays so.`;
    } else {
      // Not for gmail.com and the like: that is not the company's website.
      const website = `https://${email.split("@")[1]}`;
      const { data: created, error } = await supabase
        .from("companies")
        .insert({ name: company_name, kind: "vendor", website: siteOfWebsite(website) && website, user_id: user.id })
        .select("id")
        .single();
      if (error) return { error: `Couldn't save the company. Try again. Reference: ${logError("gmail new contact", error)}` };
      companyId = created.id;
    }
  }

  const { data: contact, error } = await supabase
    .from("contacts")
    .insert({ full_name, email, title, phone, company_id: companyId, user_id: user.id })
    .select("id, email, company_id, full_name, gmail_read_at")
    .single();
  if (error) return { error: `Couldn't save the contact. Try again. Reference: ${logError("gmail new contact", error)}` };

  // The next check leaves this person out. Until then the row only says what is saved already.
  const { error: kept } = await supabase.from("gmail_suggestions").delete().eq("user_id", user.id).eq("email", email);
  if (kept) logError("gmail new contact", kept);

  let logged = 0;
  let rest = "";
  try {
    const conn = await loadConnection(supabase, user.id);
    if (conn) {
      const { added, readUntil } = await logEmailsFor(supabase, user.id, conn, await accessTokenFor(conn), [contact as SyncContact], Date.now());
      logged = added;
      if (readUntil === null) rest = " Not everything is read yet. Press Sync now on your Settings page in a minute to continue.";
    }
  } catch (e) {
    rest = ` Their emails could not be logged. Press Sync now on your Settings page to try again. Reference: ${logError("gmail new contact", e)}`;
  }

  revalidatePath("/app", "layout");
  return {
    ok: true,
    link: `/app/contacts/${contact.id}`,
    message: `${full_name} saved${logged ? ` with ${logged} email${logged === 1 ? "" : "s"} logged` : ""}.${archived}${rest}`,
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
  /** `checkedAt`: not from a new check, but what is stored, last checked then. */
  | { ok: true; suggestions: Suggestion[]; more: boolean; checkedAt?: string }
  | { ok: false; error: string; notConnected?: boolean };

/** Checks a period of Gmail (see activity-period.ts), which it remembers, for people who aren't contacts yet, and stores the result without any text or subject. */
export async function loadSuggestions(value: string): Promise<SuggestionsResult> {
  const { supabase, user } = await requireUser();
  const period = parsePeriod(value);
  if (!period) return { ok: false, error: "Choose a valid period." };
  let conn;
  try {
    conn = await loadConnection(supabase, user.id);
  } catch (e) {
    return { ok: false, error: failure(e).error! };
  }
  if (!conn) return { ok: false, notConnected: true, error: "Connect Gmail on your Settings page to see suggestions." };
  await storePageFilter(supabase, "gmail_suggestions", { period: value, field: "last_email" }); // a problem is logged, and only the memory is lost
  try {
    const { contactSuggestions, storeSuggestions } = await import("@/lib/gmail-sync");
    const contacts = await all<SavedContact>((from, to) => supabase.from("contacts").select("email, full_name, phone").order("id").range(from, to));
    const companies = await all<SavedCompany>((from, to) => supabase.from("companies").select("name, website").not("website", "is", null).order("id").range(from, to));
    const { found, more } = await contactSuggestions(conn, contacts, companies, periodInstants(period, new Date(), await getTimeZone()));
    const stored = await all<StoredSuggestion>((from, to) => supabase.from("gmail_suggestions").select(STORED_SUGGESTION).eq("user_id", user.id).order("id").range(from, to));
    const merged = mergeChecks(stored.map(toSuggestion), found);
    if (!(await storeSuggestions(supabase, user.id, conn, merged))) return { ok: false, error: "Gmail was disconnected or changed meanwhile. Open this page again." };
    const suggestions = merged.filter((s) => !s.exclusion);
    const { error } = await supabase
      .from("gmail_connections")
      .update({ last_scanned_at: new Date().toISOString() })
      .eq("user_id", user.id)
      .eq("google_email", conn.google_email); // another mailbox still needs its first check
    if (error) logError("gmail scan time", error);
    const old = await supabase.from("gmail_suggestions").delete().eq("user_id", user.id).lt("processed_at", keptSince());
    if (old.error) logError("gmail sync result", old.error);
    revalidatePath("/app/contacts/suggestions"); // so that Back shows this result
    return { ok: true, suggestions, more };
  } catch (e) {
    const f = failure(e);
    if (e instanceof SaveError) return { ok: false, error: f.error!.replace("save your emails", "save the result") };
    return { ok: false, error: f.error ?? "Gmail didn't respond." };
  }
}
