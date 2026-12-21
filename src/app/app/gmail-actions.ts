"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import {
  GmailAuthError,
  decryptToken,
  getAccessToken,
  getMessageMeta,
  listMessageIds,
  revokeToken,
} from "@/lib/gmail";
import { buildQuery, chunk, messageToActivity, type ContactEmail } from "@/lib/gmail-parse";
import type { FormState } from "@/lib/validation";

const FIRST_SYNC_DAYS = 90;
const MAX_MESSAGES_PER_SYNC = 300;
const ADDRESSES_PER_QUERY = 20;

/** Pulls emails exchanged with saved contacts and logs each one once as an "Email" activity. */
export async function syncGmail(): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const { data: conn } = await supabase
    .from("gmail_connections")
    .select("google_email, refresh_token_enc, last_synced_at")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!conn) return { error: "Connect Gmail first." };

  const { data: contacts } = await supabase
    .from("contacts")
    .select("id, email, company_id, full_name")
    .not("email", "is", null);
  const byEmail = new Map<string, ContactEmail>();
  for (const c of (contacts ?? []) as ContactEmail[]) {
    const e = c.email.trim().toLowerCase();
    if (e && e !== conn.google_email && !byEmail.has(e)) byEmail.set(e, c);
  }
  if (byEmail.size === 0) return { error: "Add an email address to at least one contact, then sync." };

  const startedAt = new Date();
  // Re-scan a day of overlap so nothing at the boundary is missed; duplicates are ignored.
  const since = conn.last_synced_at
    ? new Date(conn.last_synced_at).getTime() / 1000 - 86400
    : startedAt.getTime() / 1000 - FIRST_SYNC_DAYS * 86400;

  let added = 0;
  try {
    const accessToken = await getAccessToken(decryptToken(conn.refresh_token_enc));
    const ids = new Set<string>();
    for (const group of chunk([...byEmail.keys()], ADDRESSES_PER_QUERY)) {
      if (ids.size >= MAX_MESSAGES_PER_SYNC) break;
      for (const id of await listMessageIds(accessToken, buildQuery(group, since), MAX_MESSAGES_PER_SYNC - ids.size)) {
        ids.add(id);
      }
    }

    const rows = [];
    for (const batch of chunk([...ids], 10)) {
      const metas = await Promise.all(batch.map((id) => getMessageMeta(accessToken, id)));
      for (const m of metas) {
        const row = messageToActivity(m, conn.google_email, byEmail);
        if (row) rows.push({ ...row, user_id: user.id });
      }
    }

    if (rows.length > 0) {
      const { data, error } = await supabase
        .from("activities")
        .upsert(rows, { onConflict: "user_id,external_id", ignoreDuplicates: true })
        .select("id");
      if (error) throw new Error(`save failed: ${error.message}`);
      added = data?.length ?? 0;
    }

    await supabase
      .from("gmail_connections")
      .update({ last_synced_at: startedAt.toISOString(), last_error: null })
      .eq("user_id", user.id);
  } catch (e) {
    const expired = e instanceof GmailAuthError;
    console.error("gmail sync failed", e instanceof Error ? e.message : e);
    await supabase
      .from("gmail_connections")
      .update({ last_error: expired ? "Google access expired. Reconnect Gmail." : "Last sync failed." })
      .eq("user_id", user.id);
    revalidatePath("/app", "layout");
    return { error: expired ? "Google access expired. Disconnect and connect Gmail again." : "Sync failed. Try again in a minute." };
  }

  revalidatePath("/app", "layout");
  return { ok: true, message: added === 1 ? "1 new email logged." : `${added} new emails logged.` };
}

/** Revokes the Google grant and deletes the stored token. Already-logged emails stay as activities. */
export async function disconnectGmail() {
  const { supabase, user } = await requireUser();
  const { data: conn } = await supabase
    .from("gmail_connections")
    .select("refresh_token_enc")
    .eq("user_id", user.id)
    .maybeSingle();
  if (conn) {
    try {
      await revokeToken(decryptToken(conn.refresh_token_enc));
    } catch {
      // The row is deleted regardless, so the app can no longer use the token.
    }
    await supabase.from("gmail_connections").delete().eq("user_id", user.id);
  }
  revalidatePath("/app", "layout");
}
