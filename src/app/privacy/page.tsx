import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy Policy" };

// Starter policy for the beta. Have it reviewed before charging customers.
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-slate-700">
      <Link href="/" className="text-sm text-slate-500">← Home</Link>
      <h1 className="mt-4 text-3xl font-semibold text-slate-900">Privacy Policy</h1>
      <div className="mt-6 space-y-4 text-sm leading-6">
        <p>CareerOS stores the information you enter about your job search: companies, contacts, jobs, submissions, tasks and notes, plus your account email and profile.</p>
        <p>Your data is private to your account. Every record is protected by database row-level security so that no other user can read or change it.</p>
        <p>We do not sell your data and we do not share it with recruiters, vendors or employers. We do not read your email or calendar; any future integration will ask for your explicit consent first.</p>
        <p>We use Supabase to store data and run sign-in, and Vercel to host the application. Both process data on our behalf.</p>
        <p>You can delete any record at any time. To delete your account and all its data, contact us and we will remove it within 30 days.</p>
      </div>
    </main>
  );
}
