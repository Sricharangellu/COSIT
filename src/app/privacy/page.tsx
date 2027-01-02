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
  const jobSearch = jobSearchEnabled();
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-slate-700">
      <Link href="/" className="text-sm text-slate-500">← Home</Link>
      <h1 className="mt-4 text-3xl font-semibold text-slate-900">Privacy Policy</h1>
      <div className="mt-6 space-y-4 text-sm leading-6">
        <p>
          COSIT stores the information you enter about your job search: companies, contacts, jobs, submissions, interviews, tasks and notes. It also
          stores your account email, your profile, with your work authorization if you enter it, the date filter you last used on a page, and the views
          you save for a list, with the words in their filters.
        </p>
        <p>
          <strong>Other people.</strong> Your contacts are people such as recruiters and hiring managers. We store what you enter about them: name,
          title, email, phone, LinkedIn address and notes. For an interview, we store the interviewer&apos;s name and what you
          note about it, such as feedback. COSIT does not tell them.
        </p>
        <p>
          <strong>Job links.</strong> If you paste a link to a job, COSIT&apos;s server opens that page to fill in the form. The site sees our server
          and the name and address of COSIT, not your name or account. We do not keep the page, only what you save. We record when you had a link
          read, not which one, to limit how often this happens. These times are deleted after about a day, when someone next has a link read.
        </p>
        {jobSearch ? (
          <p>
            <strong>Resumes and skills (optional).</strong> If you upload a resume, we store the file, any text you paste, its versions, and which
            application you used it for. We also store the skills, experience and preferences you enter, and use them to score jobs with fixed
            rules. We do not send your resume to anyone or use it to train AI models. You can delete a version if you never used it for an
            application and no other version is based on it. The others stay until your account is deleted.
          </p>
        ) : null}
        <p>
          <strong>Who can see your data.</strong> Database rules (row-level security) stop other users from reading or changing your records. The
          owner of COSIT runs the database and can technically open the data stored there.
        </p>
        {jobSearch ? <p>You can download everything you recorded, with your resume files, on the Settings page at any time.</p> : null}
        <p>We do not sell your data and we do not share it with recruiters, vendors or employers.</p>
        <p>
          <strong>Gmail (optional).</strong> If you choose Connect Gmail, you grant COSIT read-only access to your Gmail through Google. We send
          Google your COSIT email address to suggest the right account. We then use Gmail only for two things:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Logging emails with your saved contacts</strong>, when you press Sync now or save a suggested contact. We send the
            contacts&apos; email addresses to Google as a search in your mailbox. For each email logged, we store whether it was sent or received,
            the contact&apos;s name, the subject, the time, Gmail&apos;s message number and a link that contains your Google address. The
            first time for each contact, we look back 90 days. We do not open the text of an email for this.
          </li>
          <li>
            <strong>Suggesting contacts</strong>, the first time you open Suggested contacts after connecting Gmail, and when you press Apply there. We look at up to 200 emails from the period you choose there (the
            last 30 days, unless you change it), also from people you have not saved. We open the text of up to 60 of them and look for a name, job
            title, company and phone number in it. We open an email from a common provider of private addresses, such as gmail.com or yahoo.com,
            only if the subject of that email mentions a job. If nothing names the company, we may use the one that a colleague at the same email domain signs with. This works with fixed rules, not with AI. Apart from
            the details we find, we keep no part of the text, and we do not keep the subject.
          </li>
        </ul>
        <p>
          <strong>What we keep from suggestions.</strong> We store the address and name of each person or program that wrote to you or that you
          wrote to, the details we found, how we found them, whether we think it is a recruiter, another person or a
          program, how sure we are, and why someone was left out. Your next check adds to this result and updates it.
          Disconnecting Gmail or connecting another mailbox deletes it. People you
          saved as contacts stay, with their details, until you delete them. A result that no check updated for 90 days is no longer shown, and is
          deleted the next time a sync or a check for suggestions succeeds.
        </p>
        <p>
          For both, we ask Google for the sender, recipients, subject and date of an email, and for marks that show a newsletter or an automatic
          message. Google also returns message numbers and labels, and can
          return a short preview of the text, which we do not use. We do not store the text of your emails or attachments. We do not send, delete or
          change any email. We do not use your Gmail data for advertising or to train AI models, and we do not transfer it to anyone else, apart
          from Supabase and Vercel, which process it for us as described below. COSIT&apos;s use of information received from Google APIs adheres to
          the Google API Services User Data Policy, including the Limited Use requirements.
        </p>
        <p>
          While Gmail is connected, we store your Google address and an encrypted access token. Disconnecting deletes this connection and asks Google
          to end our access. If Google does not confirm this, we tell you. You can also end it yourself at myaccount.google.com/permissions. Emails
          already logged stay until you delete them, and their links still contain your Google address.
        </p>
        <p>We use Supabase to store data and run sign-in, and Vercel to host the application. Both process data on our behalf.</p>
        <p>
          <strong>Logs.</strong> When something goes wrong, we record where, an error code and a reference number, without your name or what you
          typed. Entries older than 30 days are deleted when a new error is recorded. The server also keeps a log. For an unexpected error, it can
          contain text you typed. Supabase and Vercel can also log technical data, such as your IP address and the
          addresses of pages you open, which can contain words you searched or filtered for.
        </p>
        <p>
          <strong>Sign-in limits.</strong> When these are switched on, we count tries to sign in, sign up, reset or change a password, and delete an account, so that
          nobody can guess without end. We store coded forms of your IP address, and of your email or account number, that nobody can read without
          our key. Counts older than a day are deleted when someone next tries.
        </p>
        <p>
          <strong>Cookies.</strong> We use cookies to keep you signed in, to show times in your time zone, and to protect the step that connects Gmail.
          Until your browser has told us your time zone, we use the one Vercel guesses from your IP address. We do not store that guess.
        </p>
        <p>
          <strong>Deleting records.</strong> You can delete companies, contacts, jobs, submissions, tasks and activities. Submissions that were sent
          stay until your account is deleted, with their jobs, interviews and history{jobSearch ? ", and so do the resumes used for them" : ""}. The vendor, the
          recruiter and the client of a submission that was sent stay too; you can archive them. When you delete a contact, company or job, its name or title stays in
          an internal log until your account is deleted.
        </p>
        <p id="deleting-your-account" className="scroll-mt-6">
          <strong>Deleting your account.</strong> You can delete your account yourself on the Settings page, with your password. It is deleted at
          once, with everything you recorded, and nobody can undo it. If Gmail is connected, we also ask Google to end our access, and tell you if
          Google does not confirm it. You can also write to <SupportLink fallback="us" /> from the email address of your account, for example if you
          cannot log in. Then we delete it within 30 days, or tell you which part has to stay and why.
        </p>
        <p>
          <strong>What stays after that.</strong> Backups hold a copy until we delete them. We use one only to repair COSIT. If that ever brings your
          account back, tell us and we delete it again. The logs described above stay for their own time, and so can Supabase&apos;s record of sign-ins, with your email and IP
          address. What other people wrote about you in their own accounts is theirs and stays.
        </p>
        <p>
          <strong>Company workspaces.</strong> If your account belongs, or once belonged, to a company&apos;s workspace in COSIT, the button does not
          delete it. Write to us instead. The company keeps the records you added there, its invoices and payments, and a log of who did what, with
          your email address. A company that invited you keeps your address in that log too, even if you never joined.
        </p>
      </div>
    </main>
  );
}
