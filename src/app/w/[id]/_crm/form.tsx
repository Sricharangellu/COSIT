"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { buttonClass } from "@/components/ui";
import type { FormState } from "@/lib/validation";

/**
 * A form for a workspace record. Unlike ActionForm it keeps what was typed when saving fails, and it can show contacts
 * that look like the new one, with a second button to save anyway.
 */
export function CrmForm({
  action,
  workspace,
  children,
  className,
  submit,
  variant = "primary",
  pendingText = "Saving…",
  reset = false,
  confirmText,
  label,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  workspace: string;
  children?: ReactNode;
  className?: string;
  submit: ReactNode;
  variant?: keyof typeof buttonClass | "plain";
  pendingText?: string;
  reset?: boolean;
  confirmText?: string;
  /** Says what the button is for when its text alone does not. */
  label?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && reset) ref.current?.reset();
  }, [state, reset]);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    // React clears a form after its action has run, even when saving failed. Sending the data ourselves avoids that.
    e.preventDefault();
    if (pending || (confirmText && !window.confirm(confirmText))) return;
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => formAction(data));
  };

  return (
    <form ref={ref} action={formAction} onSubmit={onSubmit} className={className} noValidate>
      <input type="hidden" name="$workspace" value={workspace} />
      {children}
      {/* First, so that the Enter key never means "save as a new contact". */}
      <button
        disabled={pending}
        aria-label={label}
        className={variant === "plain" ? "text-xs text-slate-500 hover:text-red-700 disabled:opacity-60" : buttonClass[variant]}
      >
        {pending ? pendingText : submit}
      </button>
      {state.error ? (
        <div role="alert" className="text-sm text-red-700">
          <p>{state.error}</p>
          {state.similar ? (
            <>
              <ul className="my-2 list-disc pl-5">
                {state.similar.map((s) => (
                  <li key={s.id}>
                    <Link href={`/w/${workspace}/contacts/${s.id}`} className="underline">
                      {s.label}
                    </Link>
                  </li>
                ))}
              </ul>
              <button name="$anyway" value="yes" disabled={pending} className={buttonClass.secondary}>
                Save as a new contact
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {state.ok && state.message ? (
        <div role="status" className="text-sm">
          <p className="text-green-700">{state.message}</p>
          {state.skipped?.length ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
              {state.skipped.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
