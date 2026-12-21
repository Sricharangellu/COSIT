"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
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
  successMessage,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  successMessage?: string;
}) {
  const [state, formAction] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);

  return (
    <form ref={ref} action={formAction} className={className} noValidate>
      {children}
      {state.error ? (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      {state.ok && (state.message ?? successMessage) ? (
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

/** A one-button form for destructive actions, with a browser confirm step. */
export function ConfirmButton({
  action,
  fields,
  label,
  confirmText,
  pendingText = "Deleting…",
}: {
  action: (formData: FormData) => Promise<void>;
  fields: Record<string, string>;
  label: string;
  confirmText: string;
  pendingText?: string;
}) {
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(confirmText)) e.preventDefault();
      }}
    >
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <SubmitButton variant="danger" pendingText={pendingText}>
        {label}
      </SubmitButton>
    </form>
  );
}
