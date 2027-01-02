"use client";

import { useContext, useEffect, useId, useRef, useState } from "react";
import { FormContext } from "@/components/form-context";
import { Field, Textarea, buttonClass, cn } from "@/components/ui";
import { submissionHref } from "@/lib/submission-rules";
import type { SubmissionConflict } from "@/lib/validation";

/**
 * Put this directly above the button of a submission form. It shows what askBeforeSaving() in _lib/action-helpers.ts asks: this job already has
 * a submission through the same vendor, or another vendor already sent the person or has the signed RTR.
 */
export function DuplicateQuestion() {
  const { conflict: asked, pending, fieldErrors } = useContext(FormContext);
  // The form forgets the question at the next change of any field. Here it stays, with the reason being typed, until it is answered.
  const [last, setLast] = useState<SubmissionConflict>();
  const [shown, setShown] = useState(false);
  const [wasPending, setWasPending] = useState(pending);
  if (asked && asked !== last) {
    setLast(asked);
    setShown(true);
  }
  if (pending !== wasPending) {
    setWasPending(pending);
    // A change was saved or stopped by something else, or there is another question now. A new submission clears its form, see ConflictQuestion.
    if (!pending && !asked && (last?.mode === "update" || fieldErrors.duplicate)) setShown(false);
  }
  if (last && shown) return <ConflictQuestion conflict={last} current={Boolean(asked)} close={() => setShown(false)} />;

  const { duplicate, duplicateStatus, rtrAlso } = fieldErrors;
  if (!duplicate || asked) return null;
  return (
    <div role="alert" className="relative mt-3 text-sm text-red-700">
      <EnterAsksAgain />
      <p data-field-error>{duplicate}</p>
      {/* With both questions the button answers the one about the RTR. Enter in a field does not press it, and then both are asked again. */}
      {rtrAlso && duplicateStatus ? <input type="hidden" name="$allowDuplicate" value={duplicateStatus} /> : null}
      {/* Carries the chosen status: a list that saves at once already shows the old one again. */}
      <button type="submit" name={rtrAlso ? "$rtrAlso" : "$allowDuplicate"} value={rtrAlso ?? duplicateStatus} className={`mt-2 ${buttonClass.secondary}`}>
        Save anyway
      </button>
    </div>
  );
}

/** Enter in a field presses the first button of a form. This one, before those that answer, says nothing: the question comes again. */
const EnterAsksAgain = () => <button type="submit" tabIndex={-1} aria-hidden="true" className="sr-only" />;

const primary = cn(buttonClass.primary, "w-full text-center sm:w-auto");
const secondary = cn(buttonClass.secondary, "w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:w-auto");

/** `current`: this is the answer to the last submit, not one from before that. */
function ConflictQuestion({ conflict, current, close }: { conflict: SubmissionConflict; current: boolean; close: () => void }) {
  const { pending, fieldErrors } = useContext(FormContext);
  const [open, setOpen] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const { mode, kind, vendor } = conflict;
  const closed = kind === "closed";
  const refusedReason = fieldErrors.duplicate_reason; // the form takes people to that field

  useEffect(() => {
    if (current && !refusedReason) heading.current?.focus();
  }, [conflict, current, refusedReason]);

  const leave = () => {
    const form = group.current?.closest("form");
    const field = form?.elements.namedItem("vendor_id") ?? form?.elements.namedItem("status") ?? form?.elements.namedItem("stage");
    close();
    if (field instanceof HTMLElement) field.focus();
  };
  const leaveNow = useRef(leave);
  useEffect(() => {
    leaveNow.current = leave;
  });
  useEffect(() => {
    const form = group.current?.closest("form");
    if (!form) return;
    // Another vendor, or another place on the board, is another question.
    const change = (e: Event) => {
      if (e.target instanceof HTMLSelectElement && (e.target.name === "vendor_id" || e.target.name === "stage")) close();
    };
    // The form clears itself once the submission is saved. A list that saves at once also does it when it was not.
    const reset = () => {
      if (mode === "create") leaveNow.current();
    };
    const input = (e: Event) => {
      if (e.target instanceof HTMLInputElement && e.target.name === "new_vendor") close();
    };
    form.addEventListener("change", change);
    form.addEventListener("input", input);
    form.addEventListener("reset", reset);
    return () => {
      form.removeEventListener("change", change);
      form.removeEventListener("input", input);
      form.removeEventListener("reset", reset);
    };
  }, [mode, close]);

  // Not `disabled`, which would lose the place of someone who uses the keyboard.
  const answer = { type: "submit", "aria-disabled": pending, onClick: (e: React.MouseEvent) => pending && e.preventDefault(), className: cn(secondary, pending && "opacity-60") } as const;
  const was = conflict.facts[0]?.value.toLowerCase();

  return (
    <div ref={group} role="group" aria-labelledby={`${id}-title`} className="relative mt-2 max-w-2xl rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
      <EnterAsksAgain />
      <h3 ref={heading} id={`${id}-title`} tabIndex={-1} className="font-semibold outline-none">
        {!closed ? "Possible duplicate submission" : vendor ? "Submitted through this vendor before" : "You applied directly before"}
      </h3>
      <p data-field-error={current ? "" : undefined} className="mt-1">
        {closed
          ? `This job had ${vendor ? `a submission through ${vendor}` : "a direct application"}. It was ${was}${conflict.closedOn ? ` on ${conflict.closedOn}` : ""}. `
          : `This job already has ${vendor ? "a submission through this vendor" : "a direct application"}. `}
        {closed ? "Nothing was saved yet." : mode === "create" ? "Review the existing submission before creating another one." : "Nothing was saved. Review the existing submission first."}
      </p>
      <div className="mt-3 wrap-anywhere text-slate-800">
        <p className="font-medium">{conflict.title}</p>
        <p>{[vendor ?? "Direct application", ...conflict.facts.map((f) => f.value)].join(" · ")}</p>
      </div>
      {conflict.alsoSent ? (
        <>
          <p className="mt-3">{conflict.alsoSent}</p>
          <input type="hidden" name="$allowDuplicate" value={conflict.submitAs} />
        </>
      ) : null}
      {conflict.rtrAlso ? (
        <>
          <p className="mt-3">{conflict.rtrAlso.replaceAll("\n", " ")}</p>
          <input type="hidden" name="$rtrAlso" value={conflict.rtrAlso} />
        </>
      ) : null}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <a href={submissionHref(conflict)} target="_blank" className={primary}>
          Open existing submission
        </a>
        <button type="button" onClick={leave} className={secondary}>
          Cancel
        </button>
        {closed ? (
          <button {...answer} name="$again" value={conflict.id}>
            {pending ? "Saving…" : mode === "create" ? "Submit again" : "Save anyway"}
          </button>
        ) : null}
      </div>
      {conflict.others?.length ? (
        <ul className="mt-2 space-y-1">
          {conflict.others.map((o) => (
            <li key={o.id}>
              <a href={submissionHref({ id: o.id, job_id: conflict.job_id })} target="_blank" className="underline">
                Open existing submission: {o.label}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-xs">It opens in a new tab, so what you typed here stays.</p>
      {!closed && mode === "create" ? (
        <div className="mt-3">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-anyway`}
            onClick={() => setOpen(!open)}
            className="rounded py-1 font-medium underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <span aria-hidden>{open ? "▾" : "▸"} </span>
            Add another one anyway
          </button>
          <div id={`${id}-anyway`} hidden={!open} className="mt-2 space-y-3">
            <Field label="Why do you need a second one?" htmlFor={`${id}-reason`} hint="It is saved in the history. The existing submission does not change.">
              <Textarea id={`${id}-reason`} name="duplicate_reason" required rows={2} maxLength={500} />
            </Field>
            <button {...answer} name="$duplicateOf" value={conflict.id}>
              {pending ? "Saving…" : "Add with this reason"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
