import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { jobSearchEnabled } from "@/lib/env";
import { SupportLink } from "@/components/support-link";

export const metadata: Metadata = { title: "Privacy Policy" };

// Starter policy for the beta. Have it reviewed before charging customers.
export default async function PrivacyPage() {
  // The setting is read when the page is opened, not when the app is built.
  await connection();
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-slate-700">
      <Link href="/" className="text-sm text-slate-500">← Home</Link>
      <h1 className="mt-4 text-3xl font-semibold text-slate-900">Privacy Policy</h1>
      <div className="mt-6 space-y-4 text-sm leading-6">
        <p>COSIT stores the information you enter about your job search: companies, contacts, jobs, submissions, tasks and notes, plus your account email, your profile and the date filter you last used on a page.</p>
        {jobSearchEnabled() ? (
          <p>
            <strong>Resumes and skills (optional).</strong> If you upload a resume, we store the file, any text you paste, its versions, and which
            application you used it for. We also store the skills, experience and preferences you enter, and use them to score jobs with fixed
            rules. We do not send your resume to anyone or use it to train AI models. You can delete a version you never used for an application.
            The others stay until you delete your account.
          </p>
        ) : null}
        <p>Your data is private to your account. Every record is protected by database row-level security so that no other user can read or change it.</p>
        {jobSearchEnabled() ? <p>You can download everything you recorded, with your resume files, on the Profile page at any time.</p> : null}
        <p>We do not sell your data and we do not share it with recruiters, vendors or employers.</p>
        <p><strong>Gmail (optional).</strong> If you choose Connect Gmail, you grant COSIT read-only access to your Gmail through Google. We use it only to (1) find emails exchanged with contacts you have saved, storing the sender, recipients, subject, date and a link to each such email as an activity in your account, and (2) when you open Suggested contacts, show you the people you exchanged email with in the period you choose there (the last 30 days, unless you change it), so you can choose whom to save. For (2), COSIT opens the text of up to 60 emails and looks for a name, job title, company and phone number in it. It opens an email from a common provider of private addresses, such as gmail.com or yahoo.com, only if the subject of that email mentions a job. It works with fixed rules, not with AI, and keeps no part of the text or the subject. It stores the result: the address and name of each person or program that wrote to you or that you wrote to, the details it found, how it found them, and why someone was left out. Your next check adds to this result and updates it, and disconnecting Gmail or connecting another mailbox deletes it. A result that no check updated for 90 days is deleted the next time you sync Gmail. We do not store message bodies or attachments, do not send, delete or change any email, do not use your Gmail data for advertising or to train AI models, and do not transfer it to anyone else. Your Google access token is stored encrypted. Disconnecting removes the token and revokes our access with Google; you can also revoke it at myaccount.google.com/permissions. COSIT&apos;s use of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.</p>
        <p>We use Supabase to store data and run sign-in, and Vercel to host the application. Both process data on our behalf.</p>
        <p>
          You can delete your records at any time, except applications that were sent and the resumes used for them, which stay on record until you delete your account. To delete your account and all its data, write to{" "}
          <SupportLink fallback="us" /> from the email address of your account, and we will remove it within 30 days.
        </p>
      </div>
    </main>
  );
}
