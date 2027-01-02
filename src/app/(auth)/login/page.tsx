import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input } from "@/components/ui";
import { safeNext } from "@/lib/next-path";
import { signIn } from "../actions";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string; deleted?: string }> }) {
  const { error, next: rawNext, deleted } = await searchParams;
  const next = safeNext(rawNext);
  return (
    <>
      <h1 className="text-xl font-semibold text-slate-900">Welcome back</h1>
      <p className="mt-1 text-sm text-slate-600">{next ? "Log in to open your invitation." : "Log in to your career command center."}</p>
      {error === "link" ? (
        <p role="alert" className="mt-4 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          That link is invalid or has expired. Log in, or sign up again to get a new one.
        </p>
      ) : null}
      {error === "confirmed" ? (
        <p role="status" className="mt-4 rounded-md bg-green-50 p-3 text-sm text-green-800">
          Your email is confirmed. Log in to continue.
        </p>
      ) : null}
      {/* Worded so that it is also true for someone who was only sent this link. */}
      {deleted ? (
        <p role="status" className="mt-4 rounded-md bg-green-50 p-3 text-sm text-green-800">
          If you just deleted your account, it is gone, with everything you recorded.
          {deleted === "gmail"
            ? " Google didn't confirm that COSIT's access to your Gmail has ended. COSIT deleted its key. You can also remove COSIT yourself at myaccount.google.com/permissions."
            : ""}
        </p>
      ) : null}
      <ActionForm action={signIn} className="mt-6 space-y-4" resetOnSuccess={false}>
        {next ? <input type="hidden" name="$next" value={next} /> : null}
        <Field label="Email" htmlFor="email">
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
        <SubmitButton className="w-full" pendingText="Logging in…">
          Log in
        </SubmitButton>
      </ActionForm>
      <p className="mt-4 text-center text-sm">
        <Link href="/forgot-password" className="font-medium text-indigo-600 hover:text-indigo-500">
          Forgot password?
        </Link>
      </p>
      <p className="mt-6 text-center text-sm text-slate-600">
        New to COSIT?{" "}
        <Link href={next ? `/signup?next=${encodeURIComponent(next)}` : "/signup"} className="font-medium text-indigo-600 hover:text-indigo-500">
          Create a free account
        </Link>
      </p>
    </>
  );
}
