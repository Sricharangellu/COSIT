import Link from "next/link";
import type { Metadata } from "next";
import { SupportLink } from "@/components/support-link";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Terms of Service" };

// Starter terms for the beta. Have them reviewed before charging customers.
export default function TermsPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-slate-700">
      <Link href="/" className="text-sm text-slate-500">← Home</Link>
      <h1 className="mt-4 text-3xl font-semibold text-slate-900">Terms of Service</h1>
      <div className="mt-6 space-y-4 text-sm leading-6">
        <p>COSIT is offered free during its beta, as is, without warranties. Features may change.</p>
        <p>You are responsible for the information you store, including information about other people such as recruiters, and for having the right to store it.</p>
        <p>Do not use COSIT to send spam, to break the law, or to try to access other users&apos; data.</p>
        <p>We may suspend accounts that break these terms. You may stop using COSIT at any time.</p>
        {env.supportEmail() ? <p>Questions? Write to <SupportLink />.</p> : null}
      </div>
    </main>
  );
}
