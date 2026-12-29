"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input } from "@/components/ui";
import { readRecoveryLink, type RecoveryTokens } from "@/lib/recovery-link";
import type { FormState } from "@/lib/validation";
import { updatePassword } from "../actions";

const linkClass = "font-medium text-indigo-600 hover:text-indigo-500";

export function ResetPasswordForm() {
  // undefined until the link has been read: the part after # never reaches the server.
  const [tokens, setTokens] = useState<RecoveryTokens | null>();
  const [done, setDone] = useState(false);
  const sent = useRef(false);
  const [sentBefore, setSentBefore] = useState(false);

  useEffect(() => {
    const found = readRecoveryLink(window.location.hash);
    // Keep the tokens out of the address bar and the browser history.
    window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address can only be read in the browser
    setTokens((current) => found ?? current ?? null);
  }, []);

  if (done) {
    return (
      <>
        <p role="status" className="mt-4 rounded-md bg-green-50 p-3 text-sm text-green-800">
          Your password has been changed. Log in with your new password.
        </p>
        <p className="mt-6 text-center text-sm">
          <Link href="/login" className={linkClass}>
            Log in
          </Link>
        </p>
      </>
    );
  }
  if (tokens === undefined) return <p className="mt-4 text-sm text-slate-600">Checking your link…</p>;
  if (tokens === null) {
    return (
      <>
        <p role="alert" className="mt-4 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          This link is invalid, has expired or was already used.{sentBefore ? null : " Your password has not been changed."}
        </p>
        <p className="mt-6 text-center text-sm">
          <Link href="/forgot-password" className={linkClass}>
            Request a new link
          </Link>
        </p>
      </>
    );
  }

  const save = async (state: FormState, formData: FormData) => {
    // If the answer to an earlier try was lost, that try may have changed the password and used up the link.
    const before = sent.current;
    sent.current = true;
    const result = await updatePassword(state, formData);
    if (result.ok) setDone(true);
    // The session behind the link is gone, so offer a new link instead of the form.
    if (result.linkExpired) {
      setSentBefore(before);
      setTokens(null);
    }
    return result;
  };
  return (
    <>
      <p className="mt-1 text-sm text-slate-600">You&apos;ll be logged out on all your devices.</p>
      <ActionForm action={save} className="mt-6 space-y-4" resetOnSuccess={false}>
        <input type="hidden" name="access_token" value={tokens.access_token} />
        <input type="hidden" name="refresh_token" value={tokens.refresh_token} />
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
