"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input } from "@/components/ui";
import type { FormState } from "@/lib/validation";
import { signUp } from "../actions";

export function SignUpForm({ next }: { next: string | null }) {
  const [sent, setSent] = useState(false);
  const submit = async (state: FormState, form: FormData) => {
    const result = await signUp(state, form);
    if (result?.ok) setSent(true); // nothing comes back when it leads to the app
    return result;
  };
  if (sent) {
    return (
      <div role="status" className="mt-6 rounded-md bg-green-50 p-4 text-sm text-green-800">
        Check your inbox. We sent a link to confirm your email. Click it to continue.
      </div>
    );
  }
  return (
    <ActionForm action={submit} className="mt-6 space-y-4" resetOnSuccess={false}>
      {next ? <input type="hidden" name="$next" value={next} /> : null}
      <Field label="Full name" htmlFor="full_name">
        <Input id="full_name" name="full_name" autoComplete="name" required />
      </Field>
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 8 characters.">
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
      </Field>
      <SubmitButton className="w-full" pendingText="Creating account…">
        Create free account
      </SubmitButton>
    </ActionForm>
  );
}
