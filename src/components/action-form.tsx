"use client";

import Link from "next/link";
import { startTransition, useActionState, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/validation";
import { FormContext } from "@/components/form-context";
import { buttonClass, cn } from "@/components/ui";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

/**
 * A form bound to a server action that returns FormState. Keeps what was typed when
 * the action reports a problem, and resets itself only after a successful submit.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = true,
  resetOnError = false,
  successMessage,
  requireChanges = false,
  done,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  /** For a field that saves at once: show the saved value again when saving failed. */
  resetOnError?: boolean;
  successMessage?: string;
  /** Keep the save button off until something has been edited. */
  requireChanges?: boolean;
  /** Shown in place of the form after a successful submit. */
  done?: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [dirty, setDirty] = useState(false);
  const [edited, setEdited] = useState<FormState | null>(null);
  const [handled, setHandled] = useState(state);
  if (state !== handled) {
    setHandled(state);
    if (state.ok) setDirty(false);
  }
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if ((state.ok && resetOnSuccess) || (state.error && resetOnError)) ref.current?.reset();
  }, [state, resetOnSuccess, resetOnError]);

  // Messages from the last submit are stale once another is running or the user edits.
  const stale = pending || edited === state;
  const fieldErrors = stale ? {} : (state.fieldErrors ?? {});
  const change = () => {
    setDirty(true);
    setEdited(state);
  };

  if (state.ok && done) return done;
  return (
    <form
      ref={ref}
      action={formAction}
      className={className}
      noValidate
      onInput={change}
      onChange={change}
      // Submitting through onSubmit stops React from clearing the fields after a failed save.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        setEdited(null);
        startTransition(() => formAction(data));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLSelectElement) e.preventDefault();
      }}
    >
      <FormContext value={{ pending, clean: requireChanges && !dirty, fieldErrors }}>{children}</FormContext>
      {!stale && state.error && !state.fieldErrors ? (
        <div role="alert" className="mt-3 text-sm text-red-700">
          <p>{state.error}</p>
          {state.duplicateId ? (
            <div className="mt-2 flex items-center gap-3">
              <Link href={`/app/contacts/${state.duplicateId}`} className="text-indigo-600 underline">
                View existing contact
              </Link>
              <button type="submit" name="$allowDuplicate" value="1" className={buttonClass.secondary}>
                Save anyway
              </button>
            </div>
          ) : null}
          {state.similar ? (
            <div className="mt-2 space-y-3 text-slate-700">
              <ul className="space-y-2">
                {state.similar.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-3">
                    <Link href={`/app/jobs/${s.id}`} className="text-indigo-600 underline">
                      {s.label}
                    </Link>
                    {s.canAddLink ? (
                      <button type="submit" name="$addLinkTo" value={s.id} className={buttonClass.secondary}>
                        Same job: add the link to it
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
              <button type="submit" name="$allowDuplicate" value="1" className={buttonClass.secondary}>
                Save as a new job
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {!stale && state.ok && (state.message ?? successMessage) ? (
        <div role="status" className="mt-3 text-sm">
          <p className="text-green-700">{state.message ?? successMessage}</p>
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
  const status = useFormStatus();
  const form = useContext(FormContext);
  const pending = status.pending || form.pending;
  return (
    <button type="submit" disabled={pending || form.clean} className={cn(buttonClass[variant], className)}>
      {pending ? pendingText : children}
    </button>
  );
}

/** A one-button form for destructive actions, confirmed in place. */
export function ConfirmButton({
  action,
  fields,
  label,
  confirmText,
  pendingText = "Deleting…",
  ariaLabel,
}: {
  action: Action;
  fields: Record<string, string>;
  label: string;
  confirmText: string;
  pendingText?: string;
  ariaLabel?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" aria-label={ariaLabel} onClick={() => setAsking(true)} className={buttonClass.danger}>
        {label}
      </button>
    );
  }
  return (
    <ActionForm action={action} className="flex flex-wrap items-center justify-end gap-2">
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <span role="alert" className="text-sm text-slate-700">
        {confirmText}
      </span>
      <SubmitButton variant="danger" pendingText={pendingText}>
        {label}
      </SubmitButton>
      <button type="button" onClick={() => setAsking(false)} className={buttonClass.ghost}>
        Cancel
      </button>
    </ActionForm>
  );
}
