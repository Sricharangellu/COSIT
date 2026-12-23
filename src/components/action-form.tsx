"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { FieldErrors } from "@/components/field-error";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/validation";
import { buttonClass, cn } from "@/components/ui";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

/**
 * A form bound to a server action that returns FormState. Shows the first
 * validation or server error, and resets itself after a successful submit.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = true,
  successMessage = "Saved.",
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  successMessage?: string;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  const allowReset = useRef(false);
  useEffect(() => {
    if (!state.ok || !resetOnSuccess) return;
    allowReset.current = true;
    ref.current?.reset();
    allowReset.current = false;
  }, [state, resetOnSuccess]);

  return (
    <form
      ref={ref}
      action={formAction}
      // React 19 resets a form after any action, which would wipe input on an error.
      onReset={(e) => {
        if (!allowReset.current) e.preventDefault();
      }}
      className={className}
      noValidate
    >
      <FieldErrors.Provider value={isPending ? undefined : state.fieldErrors}>{children}</FieldErrors.Provider>
      {state.error && !state.fieldErrors && !isPending ? (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      {state.ok && !isPending ? (
        <p role="status" className="mt-3 text-sm text-green-700">
          {state.message ?? successMessage}
        </p>
      ) : null}
    </form>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  className,
  pendingText = "Saving…",
}: {
  children: ReactNode;
  variant?: keyof typeof buttonClass;
  className?: string;
  pendingText?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={cn(buttonClass[variant], className)}>
      {pending ? pendingText : children}
    </button>
  );
}

/** A destructive action behind an in-app second click, so nothing is deleted by one tap. */
export function ConfirmButton({
  action,
  fields,
  label,
  confirmText,
  pendingText = "Deleting…",
  variant = "danger",
}: {
  action: (formData: FormData) => Promise<void>;
  fields: Record<string, string>;
  label: string;
  confirmText: string;
  pendingText?: string;
  variant?: keyof typeof buttonClass;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={buttonClass[variant]}>
        {label}
      </button>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <span className="text-xs text-slate-700">{confirmText}</span>
      <SubmitButton variant="danger" pendingText={pendingText}>
        Confirm
      </SubmitButton>
      <button type="button" onClick={() => setAsking(false)} className={buttonClass.ghost}>
        Cancel
      </button>
    </form>
  );
}
