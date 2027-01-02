import { maybe, must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, Field, Input, PageHeader, Select, Textarea, buttonClass, formatDate } from "@/components/ui";
import { FieldError } from "@/components/form-context";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { WORK_MODES, WORK_MODE_LABEL } from "@/lib/domain";
import { DEFAULT_WEIGHTS, PARTS, PART_LABEL } from "@/lib/job-score";
import { LEVELS, LEVEL_LABEL, type SearchPreferences } from "@/lib/job-search";
import { gmailConfigured } from "@/lib/gmail";
import type { Profile } from "@/lib/types";
import { changePassword, deleteAccount, signOutOtherDevices } from "../account-actions";
import { savePreferences, updateProfile } from "../profile-actions";
import { loadPreferences } from "../_components/search-data";
import { saveLookingFor } from "../search-actions";
import { disconnectGmail, syncGmail } from "../gmail-actions";

export const metadata: Metadata = { title: "Settings" };
/** Seconds. Also for the actions on this page: a Gmail sync can take most of it. */
export const maxDuration = 60;

const GMAIL_NOTICE: Record<string, { tone: "ok" | "error"; text: string }> = {
  connected: { tone: "ok", text: "Gmail connected. Add the people you email from Contacts → Suggested from Gmail." },
  cancelled: { tone: "error", text: "Gmail wasn't connected because the Google sign-in was cancelled." },
  scope: { tone: "error", text: "Gmail wasn't connected. Tick the box that allows COSIT to read your email, then try again." },
  error: { tone: "error", text: "Gmail couldn't be connected. Please try again." },
  disconnected: { tone: "ok", text: "Gmail disconnected." },
  unconfirmed: {
    tone: "error",
    text: "Gmail is disconnected here and COSIT deleted its access. Google didn't confirm it, so COSIT may still be listed in your Google Account. You can remove it there: open Security, then your connections to third-party apps.",
  },
};

type GmailConnection = { google_email: string; connected_at: string; last_synced_at: string | null; last_scanned_at: string | null; last_error: string | null };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const { supabase, user } = await requireUser();
  const [profileRes, gmailRes, params] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle<Profile>(),
    supabase
      .from("gmail_connections")
      .select("google_email, connected_at, last_synced_at, last_scanned_at, last_error")
      .eq("user_id", user.id)
      .maybeSingle<GmailConnection>(),
    searchParams,
  ]);
  const timeZone = await getTimeZone();
  const profile = maybe(profileRes);
  const gmail = maybe(gmailRes);
  // Contacts from before the last sync that were never read. The person's own address never is.
  const unread = gmail?.last_synced_at
    ? must(
        await supabase
          .from("contacts")
          .select("id")
          .is("gmail_read_at", null)
          .lt("created_at", gmail.last_synced_at)
          .not("email", "ilike", gmail.google_email.replace(/[%_\\]/g, (m) => `\\${m}`))
          .limit(1),
      )
    : [];
  const prefs = jobSearchEnabled() ? await loadPreferences(supabase) : null;
  const notice = params.gmail ? GMAIL_NOTICE[params.gmail] : undefined;

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description={user.email} />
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
            <Field label="Work authorization" htmlFor="work_authorization" hint="Other users cannot see this.">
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
      {prefs ? <LookingFor prefs={prefs} /> : null}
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
                Connected as <strong>{gmail.google_email}</strong>.{" "}
                {gmail.last_synced_at
                  ? `Email last synced ${formatDate(gmail.last_synced_at, true, timeZone)}.`
                  : "No complete sync since you connected Gmail. Press Sync now to log emails with all your contacts. Saving a suggested person logs their emails too."}
                {gmail.last_scanned_at ? ` Last scanned for suggestions ${formatDate(gmail.last_scanned_at, true, timeZone)}.` : ""}
              </p>
              {gmail.last_error ? <p className="text-red-700">{gmail.last_error}</p> : null}
              {unread.length ? <p>The next sync looks back 90 days, so emails you deleted from COSIT may appear again once.</p> : null}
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
                Connect Gmail to log emails with your saved contacts when you press Sync now or save a suggested contact.
                To suggest contacts, COSIT also looks at other emails and opens the text of some of them to find a name,
                title, company and phone number. It stores the details it finds, not the text. It never sends, deletes or changes mail, and
                you can disconnect at any time. <Link href="/privacy" className="underline">What COSIT reads and stores</Link>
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
      {prefs ? (
        <Card>
          <CardTitle>Your data</CardTitle>
          <div className="space-y-3 text-sm text-slate-700">
            <p>
              Download everything you recorded: companies, contacts, jobs, applications, history, tasks and activity as tables for Excel or Google
              Sheets, and your resume files. It is a copy to keep. COSIT cannot load it back in.
            </p>
            <a href="/app/export" className={buttonClass.secondary}>Download my data</a>
            <p className="text-slate-500">It holds personal data about you and your contacts, so keep it in a safe place.</p>
          </div>
        </Card>
      ) : null}
      <Card>
        <CardTitle>Password</CardTitle>
        <ActionForm action={changePassword} className="space-y-4">
          {/* Tells password managers which account the new password belongs to. */}
          <input type="text" name="username" autoComplete="username" value={user.email ?? ""} readOnly hidden />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Current password" htmlFor="current_password">
              <Input id="current_password" name="current_password" type="password" autoComplete="current-password" required />
            </Field>
            <p className="text-sm text-slate-500 sm:self-center">
              Don&apos;t know it? Log out, then choose &ldquo;Forgot password?&rdquo;.
            </p>
            <Field label="New password" htmlFor="password" hint="At least 8 characters.">
              <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
            </Field>
            <Field label="Confirm new password" htmlFor="confirm_password">
              <Input id="confirm_password" name="confirm_password" type="password" autoComplete="new-password" minLength={8} required />
            </Field>
          </div>
          <p className="text-sm text-slate-600">Your other devices are signed out too. You stay logged in here.</p>
          <SubmitButton>Change password</SubmitButton>
        </ActionForm>
      </Card>
      <Card>
        <CardTitle>Other devices</CardTitle>
        <div className="space-y-3 text-sm text-slate-700">
          <p>Lost a phone, or logged in on a computer that isn&apos;t yours? Sign out everywhere except here. If someone may know your password, change it instead.</p>
          <ConfirmButton
            action={signOutOtherDevices}
            fields={{}}
            label="Sign out other devices"
            pendingText="Signing out…"
            confirmText="Sign out all your other devices?"
          />
        </div>
      </Card>
      <Card>
        <CardTitle>Plan</CardTitle>
        <p className="text-sm text-slate-700">
          You&apos;re on the <Badge tone="indigo">{(profile?.plan ?? "free").toUpperCase()}</Badge> plan. Everything is free
          during the beta. {gmailConfigured() ? "Gmail connection is included. " : ""}Pro and Premium (Outlook sync, AI assistant) are coming soon.
        </p>
      </Card>
      <DeleteAccount email={user.email ?? ""} jobSearch={jobSearchEnabled()} />
    </div>
  );
}

function DeleteAccount({ email, jobSearch }: { email: string; jobSearch: boolean }) {
  const file = (href: string, text: string) => <a href={href} className="text-indigo-600 underline">{text}</a>;
  return (
    <Card>
      <CardTitle>Delete account</CardTitle>
      <details className="text-sm text-slate-700">
        <summary className="cursor-pointer text-red-700">Delete my account and everything in it</summary>
        <div className="mt-4 space-y-4">
          <p>
            This deletes your account at once: companies, contacts, jobs, submissions that were sent too, interviews, tasks, activities
            {jobSearch ? ", resumes" : ""} and your profile. If Gmail is connected, it also asks Google to end COSIT&apos;s access. Nobody can undo this.
          </p>
          <p>
            Want a copy? Download it first:{" "}
            {jobSearch ? (
              file("/app/export", "everything you recorded")
            ) : (
              <>
                {file("/app/contacts/export", "contacts")}, {file("/app/jobs/export", "jobs")} and {file("/app/submissions/export", "submissions")}. These
                tables leave out your companies, tasks, interviews and activities
              </>
            )}
            .
          </p>
          <p>
            Backups can keep your data for a while. <Link href="/privacy#deleting-your-account" className="underline">What else stays</Link>.
          </p>
          <ActionForm action={deleteAccount} className="space-y-4" resetOnSuccess={false} lost="Your account may already be deleted. Reload this page: if you have to log in and can't, it is deleted.">
            <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
            <div className="sm:max-w-xs">
              <Field label="Your password" htmlFor="account_password">
                <Input id="account_password" name="account_password" type="password" autoComplete="current-password" required />
              </Field>
            </div>
            <div>
              <label className="flex items-start gap-2">
                <input type="checkbox" name="understood" required className="mt-0.5 size-4" />
                <span>I understand that my account and records are deleted for good.</span>
              </label>
              <FieldError name="understood" />
            </div>
            <SubmitButton variant="danger" pendingText="Deleting…">Delete my account</SubmitButton>
          </ActionForm>
        </div>
      </details>
    </Card>
  );
}

function LookingFor({ prefs }: { prefs: SearchPreferences }) {
  const boxes = <T extends string>(name: string, legend: string, options: readonly T[], labels: Record<T, string>, chosen: T[]) => (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-slate-700">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map((o) => (
          <label key={o} className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name={name} value={o} defaultChecked={chosen.includes(o)} className="size-4" />
            {labels[o]}
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <Card>
      <div id="looking-for" className="scroll-mt-6">
        <CardTitle action={<Link href="/app/profile-facts" className="text-sm text-indigo-600 hover:underline">Skills and experience</Link>}>What you look for</CardTitle>
      </div>
      <p className="mb-4 text-sm text-slate-600">Used to score jobs. What you leave empty is not judged.</p>
      <ActionForm requireChanges action={saveLookingFor} className="space-y-4" resetOnSuccess={false}>
        <Field label="Target roles" htmlFor="roles" hint="One per line.">
          <Textarea id="roles" name="roles" rows={4} placeholder={"Power BI Developer\nData Analyst"} defaultValue={prefs.roles.join("\n")} />
        </Field>
        {boxes("levels", "Levels", LEVELS, LEVEL_LABEL, prefs.levels)}
        {boxes("work_modes", "Work arrangement", WORK_MODES, WORK_MODE_LABEL, prefs.work_modes)}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Years of experience" htmlFor="years_experience">
            <Input id="years_experience" name="years_experience" inputMode="decimal" defaultValue={prefs.years_experience ?? ""} />
          </Field>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Field label="Lowest pay (USD)" htmlFor="min_pay">
              <Input id="min_pay" name="min_pay" inputMode="decimal" defaultValue={prefs.min_pay ?? ""} />
            </Field>
            <Field label="Per" htmlFor="pay_unit">
              <Select id="pay_unit" name="pay_unit" defaultValue={prefs.pay_unit}>
                <option value="annual">Year</option>
                <option value="hourly">Hour</option>
              </Select>
            </Field>
          </div>
        </div>
        <details>
          <summary className="cursor-pointer text-sm text-indigo-700">How much each part counts</summary>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
            {PARTS.map((p) => (
              <Field key={p} label={PART_LABEL[p]} htmlFor={`weight_${p}`} hint={p === "role" ? "All six add up to 100." : undefined}>
                <Input id={`weight_${p}`} name={`weight_${p}`} inputMode="numeric" defaultValue={prefs.weights[p] ?? DEFAULT_WEIGHTS[p]} />
              </Field>
            ))}
          </div>
        </details>
        <SubmitButton>Save what you look for</SubmitButton>
      </ActionForm>
    </Card>
  );
}
