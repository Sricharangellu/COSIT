import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, Field, Input, PageHeader, Select, buttonClass, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { gmailConfigured } from "@/lib/gmail";
import type { Profile } from "@/lib/types";
import { savePreferences, updateProfile } from "../actions";
import { loadPreferences } from "../_components/search-data";
import { disconnectGmail, syncGmail } from "../gmail-actions";

export const metadata: Metadata = { title: "Profile" };

const GMAIL_NOTICE: Record<string, { tone: "ok" | "error"; text: string }> = {
  connected: { tone: "ok", text: "Gmail connected. Add the people you email from Contacts → Suggested from Gmail." },
  cancelled: { tone: "error", text: "Gmail wasn't connected because the Google sign-in was cancelled." },
  scope: { tone: "error", text: "Gmail wasn't connected. Tick the box that allows COSIT to read your email, then try again." },
  error: { tone: "error", text: "Gmail couldn't be connected. Please try again." },
};

type GmailConnection = { google_email: string; connected_at: string; last_synced_at: string | null; last_error: string | null };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const { supabase, user } = await requireUser();
  const [{ data }, { data: gmail }, params] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single<Profile>(),
    supabase
      .from("gmail_connections")
      .select("google_email, connected_at, last_synced_at, last_error")
      .eq("user_id", user.id)
      .maybeSingle<GmailConnection>(),
    searchParams,
  ]);
  const timeZone = await getTimeZone();
  // Read on its own so the page still works before the column's migration is applied.
  const { data: scan } = await supabase
    .from("gmail_connections")
    .select("last_scanned_at")
    .eq("user_id", user.id)
    .maybeSingle<{ last_scanned_at: string | null }>();
  const profile = data;
  const prefs = jobSearchEnabled() ? await loadPreferences(supabase) : null;
  const notice = params.gmail ? GMAIL_NOTICE[params.gmail] : undefined;

  return (
    <div className="space-y-6">
      <PageHeader title="Profile" description={user.email} />
      <Card>
        <CardTitle>About you</CardTitle>
        <ActionForm requireChanges action={updateProfile} className="space-y-4" resetOnSuccess={false} successMessage="Profile saved.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="full_name">
              <Input id="full_name" name="full_name" defaultValue={profile?.full_name ?? ""} />
            </Field>
            <Field label="Headline" htmlFor="headline">
              <Input id="headline" name="headline" placeholder="Senior Power BI Developer" defaultValue={profile?.headline ?? ""} />
            </Field>
            <Field label="Location" htmlFor="location">
              <Input id="location" name="location" placeholder="Dallas, TX" defaultValue={profile?.location ?? ""} />
            </Field>
            <Field label="Work authorization" htmlFor="work_authorization" hint="Only you can see this.">
              <Input id="work_authorization" name="work_authorization" placeholder="H-1B, GC, US Citizen…" defaultValue={profile?.work_authorization ?? ""} />
            </Field>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Field label="Target rate (USD)" htmlFor="target_rate">
                <Input id="target_rate" name="target_rate" inputMode="decimal" defaultValue={profile?.target_rate ?? ""} />
              </Field>
              <Field label="Per" htmlFor="target_rate_unit">
                <Select id="target_rate_unit" name="target_rate_unit" defaultValue={profile?.target_rate_unit ?? "hourly"}>
                  <option value="hourly">Hour</option>
                  <option value="annual">Year</option>
                </Select>
              </Field>
            </div>
          </div>
          <SubmitButton>Save profile</SubmitButton>
        </ActionForm>
      </Card>
      {prefs ? (
        <Card>
          <div id="your-day" className="scroll-mt-6">
            <CardTitle>Your day</CardTitle>
          </div>
          <ActionForm requireChanges action={savePreferences} className="space-y-4" resetOnSuccess={false} successMessage="Saved.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Minutes per day for your job search" htmlFor="minutes_per_day" hint="The Today page fits your work into this time. Empty: show everything.">
                <Input id="minutes_per_day" name="minutes_per_day" inputMode="numeric" defaultValue={prefs.minutes_per_day ?? ""} />
              </Field>
              <Field label="Days until a follow-up" htmlFor="follow_up_days" hint="Counted from the day an application was sent.">
                <Input id="follow_up_days" name="follow_up_days" inputMode="numeric" defaultValue={prefs.follow_up_days} />
              </Field>
            </div>
            <SubmitButton>Save your day</SubmitButton>
          </ActionForm>
        </Card>
      ) : null}
      {gmailConfigured() ? (
        <Card>
          <CardTitle>Gmail</CardTitle>
          {notice ? (
            <p role="status" className={notice.tone === "ok" ? "mb-3 text-sm text-green-700" : "mb-3 text-sm text-red-700"}>
              {notice.text}
            </p>
          ) : null}
          {gmail ? (
            <div className="space-y-4 text-sm text-slate-700">
              <p>
                Connected as <strong>{gmail.google_email}</strong>. Email last synced{" "}
                {gmail.last_synced_at ? formatDate(gmail.last_synced_at, true, timeZone) : "never"}.
                {scan?.last_scanned_at ? ` Last scanned for suggestions ${formatDate(scan.last_scanned_at, true, timeZone)}.` : ""}
              </p>
              {gmail.last_error ? <p className="text-red-700">{gmail.last_error}</p> : null}
              <div className="flex flex-wrap items-start gap-3">
                <Link href="/app/contacts/suggestions" className={buttonClass.secondary}>
                  Suggested contacts
                </Link>
                <ActionForm action={syncGmail} resetOnSuccess={false}>
                  <SubmitButton pendingText="Syncing…">Sync now</SubmitButton>
                </ActionForm>
                <ConfirmButton
                  action={disconnectGmail}
                  fields={{}}
                  label="Disconnect"
                  pendingText="Disconnecting…"
                  confirmText="Disconnect Gmail? Emails already logged stay in your activity history."
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-sm text-slate-700">
              <p>
                Connect Gmail to log emails you exchange with your saved contacts automatically. COSIT reads only the
                sender, recipients, subject and date of those emails. It never sends, deletes or changes mail, and you can
                disconnect at any time.
              </p>
              <p className="text-slate-500">
                Early access with limited places. Google has not reviewed COSIT yet, so it shows a warning before you connect.
              </p>
              <a href="/auth/google/start" className={buttonClass.primary}>
                Connect Gmail
              </a>
            </div>
          )}
        </Card>
      ) : null}
      <Card>
        <CardTitle>Plan</CardTitle>
        <p className="text-sm text-slate-700">
          You&apos;re on the <Badge tone="indigo">{(profile?.plan ?? "free").toUpperCase()}</Badge> plan. Everything is free
          during the beta. {gmailConfigured() ? "Gmail connection is included. " : ""}Pro and Premium (Outlook sync, AI assistant) are coming soon.
        </p>
      </Card>
    </div>
  );
}
