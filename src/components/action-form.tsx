"use client";

import Link from "next/link";
import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/validation";
import { FormContext, contentOf, unreadable, useFieldErrors } from "@/components/form-context";
import { buttonClass, cn } from "@/components/ui";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

/**
 * Without this, an action that fails, for example without a connection, replaces the page and loses what was typed.
 * `content` says what the form holds, because the advice depends on it. `lost` replaces that advice.
 */
export function keepForm(action: Action, content: () => ReturnType<typeof contentOf>, lost?: string): Action {
  // On the server the form needs the action itself, so that it also works before the page's scripts have loaded.
  if (typeof window === "undefined") return action;
  return async (state, formData) => {
    try {
      return await action(state, formData);
    } catch (error) {
      unstable_rethrow(error); // redirects and "not found"
      const holds = content();
      if (unstable_isUnrecognizedActionError(error))
        return { error: `COSIT was updated while this page was open, so nothing was changed. ${holds === "text" ? "Copy your text, reload" : "Reload"} the page and try again.` };
      // The save may have arrived although its answer did not, and then a second try would add the same thing twice.
      const next =
        lost ??
        (holds === "text"
          ? "Your text is still here. It may already be saved: open COSIT in a new tab to check before you try again."
          : holds === "password"
            ? "Try again."
            : "Check whether it worked, then try again.");
      const digest = (error as { digest?: unknown } | null)?.digest;
      if (digest) return { error: `COSIT had a problem. ${next} Reference: ${digest}` };
      return { error: `We couldn't reach COSIT. ${next}` };
    }
  };
}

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
  lost,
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
  /** What to do when the answer got lost on the way. Without it, the advice depends on what the form holds. */
  lost?: string;
}) {
  const ref = useRef<HTMLFormElement>(null);
  // eslint-disable-next-line react-hooks/refs -- read only after an action has failed, never while rendering
  const [state, formAction, pending] = useActionState(keepForm(action, () => contentOf(ref.current), lost), {});
  const [dirty, setDirty] = useState(false);
  const [edited, setEdited] = useState<FormState | null>(null);
  const [unread, setUnread] = useState<Record<string, string> | null>(null);
  const [handled, setHandled] = useState(state);
  if (state !== handled) {
    setHandled(state);
    // What was typed while the save ran is not saved yet, so the button stays on.
    if (state.ok && (edited === null || resetOnSuccess)) setDirty(false);
  }
  useEffect(() => {
    if ((state.ok && resetOnSuccess) || (state.error && resetOnError)) ref.current?.reset();
  }, [state, resetOnSuccess, resetOnError]);

  // Messages from the last submit are stale once another is running or the user edits.
  const stale = pending || edited === state;
  const fieldErrors = unread ?? (stale ? undefined : state.fieldErrors);
  const { conflict, confirm, similar } = stale ? {} : state;
  const id = useId();
  const noField = useFieldErrors(ref, id, fieldErrors);
  const change = () => {
    setDirty(true);
    setUnread(null);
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
      // The browser reports no change while a date is half filled in. A click on the button checks by itself.
      onBlur={(e) => {
        if (e.relatedTarget instanceof HTMLButtonElement) return;
        const errors = unreadable(e.currentTarget);
        if (errors) setDirty(true);
        else setUnread(null);
      }}
      // Submitting through onSubmit stops React from clearing the fields after a failed save.
      onSubmit={(e) => {
        e.preventDefault();
        const errors = unreadable(e.currentTarget);
        setUnread(errors);
        if (errors) return setEdited(state);
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        setEdited(null);
        startTransition(() => formAction(data));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLSelectElement) e.preventDefault();
      }}
    >
      <FormContext value={{ id, pending, outcome: state, clean: requireChanges && !dirty, saved: !stale && state.ok, fieldErrors: fieldErrors ?? {}, conflict, confirm, similar }}>{children}</FormContext>
      {!stale && state.error && (!state.fieldErrors || noField) ? (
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
        </div>
      ) : null}
      {/* Stays while the person types, so that they can compare and copy. */}
      {state.newer?.length ? (
        <section aria-label="Saved elsewhere" className="mt-3 space-y-2 rounded-md border border-slate-200 p-3 text-sm">
          <p className="text-slate-700">Your text is still in the form. Saving again replaces this newer text:</p>
          {state.newer.map(({ label, value }) => (
            <div key={label}>
              <p className="font-medium text-slate-900">{label}</p>
              <p className="max-h-40 overflow-y-auto wrap-anywhere whitespace-pre-wrap text-slate-700">{value || "Empty"}</p>
            </div>
          ))}
        </section>
      ) : null}
      {!stale && state.ok && (state.message ?? successMessage) ? (
        <div role="status" className="mt-3 text-sm">
          <p className="text-green-700">
            {state.message ?? successMessage}
            {state.open ? <>{" "}<Link href={state.open} className="text-indigo-600 underline">Open it</Link></> : null}
          </p>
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

/** A one-button form for actions to confirm first, in place. Most of them delete. */
export function ConfirmButton({
  action,
  fields,
  label,
  confirmText,
  pendingText = "Deleting…",
  ariaLabel,
  variant = "danger",
}: {
  action: Action;
  fields: Record<string, string>;
  label: string;
  confirmText: string;
  pendingText?: string;
  ariaLabel?: string;
  variant?: "danger" | "secondary";
}) {
  const [asking, setAsking] = useState<boolean>(); // undefined until the first click
  if (!asking) {
    return (
      <button type="button" aria-label={ariaLabel} autoFocus={asking === false} onClick={() => setAsking(true)} className={buttonClass[variant]}>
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
      <SubmitButton variant={variant} pendingText={pendingText}>
        {label}
      </SubmitButton>
      <button type="button" autoFocus onClick={() => setAsking(false)} className={buttonClass.ghost}>
        Cancel
      </button>
    </ActionForm>
  );
}
