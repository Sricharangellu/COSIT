import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input } from "@/components/ui";
import { getSignedInUser } from "@/lib/auth";
import { updatePassword } from "../actions";

export const metadata: Metadata = { title: "Choose a new password" };

// Reached from the reset email: /auth/confirm signs the user in before sending them here.
export default async function ResetPasswordPage() {
  if (!(await getSignedInUser())) redirect("/forgot-password");
  return (
    <>
      <h1 className="text-xl font-semibold text-slate-900">Choose a new password</h1>
      <p className="mt-1 text-sm text-slate-600">You&apos;ll be logged out on your other devices.</p>
      <ActionForm action={updatePassword} className="mt-6 space-y-4" resetOnSuccess={false}>
        <Field label="New password" htmlFor="password" hint="At least 8 characters.">
          <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
        </Field>
        <Field label="Confirm new password" htmlFor="confirm_password">
          <Input
            id="confirm_password"
            name="confirm_password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </Field>
        <SubmitButton className="w-full">Save new password</SubmitButton>
      </ActionForm>
    </>
  );
}
