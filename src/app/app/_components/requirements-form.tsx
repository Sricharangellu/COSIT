"use client";

import { useContext, useEffect, useRef, useState, type ComponentProps } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FormContext } from "@/components/form-context";
import { Field, Input, Textarea, buttonClass } from "@/components/ui";
import type { Requirements } from "@/lib/job-score";
import { reviewRequirements, type RequirementFields } from "@/lib/requirements-review";
import { saveRequirements } from "../search-actions";

type Review = { before: RequirementFields; changed: (keyof RequirementFields)[]; note: string };

/** The requirements of a job. `found`: what its description says, only put into the fields. "Save requirements" is the one way to save. */
export function RequirementsForm({ id, seen, saved, found }: { id: string; seen: string; saved: RequirementFields; found: Requirements | null }) {
  // The number makes new fields, because a field takes its first value only once.
  const [shown, setShown] = useState({ fields: saved, version: 0 });
  const [review, setReview] = useState<Review | null>(null);
  const readButton = useRef<HTMLButtonElement>(null);

  const show = (fields: RequirementFields, next: Review | null) => {
    setShown((s) => ({ fields, version: s.version + 1 }));
    setReview(next);
    // The form does not notice by itself, and would keep the message of the last save.
    readButton.current?.form?.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const read = () => {
    const form = readButton.current?.form;
    if (!form || !found) return;
    const data = new FormData(form);
    const value = (name: keyof RequirementFields) => String(data.get(name) ?? "");
    const now = { skills: value("skills"), preferred_skills: value("preferred_skills"), min_years: value("min_years") };
    // Read twice: Undo still goes back to what was there before the first time.
    const start = review?.changed.length ? review.before : now;
    const { fields, changed, note } = reviewRequirements(found, now, start);
    show(fields, { before: start, changed, note });
  };
  const before = (name: keyof RequirementFields) => (review?.changed.includes(name) ? `Before: ${review.before[name].trim() || "empty"}` : undefined);

  return (
    <ActionForm action={saveRequirements} resetOnSuccess={false} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="$seen" value={seen} />
      <div key={shown.version} className="grid gap-4 wrap-anywhere sm:grid-cols-2">
        <Field label="Required skills" htmlFor="need" hint={before("skills")}>
          <Textarea id="need" name="skills" defaultValue={shown.fields.skills} />
        </Field>
        <Field label="Preferred skills" htmlFor="nice" hint={before("preferred_skills")}>
          <Textarea id="nice" name="preferred_skills" defaultValue={shown.fields.preferred_skills} />
        </Field>
        <Field label="Years of experience" htmlFor="years" hint={before("min_years")}>
          <Input id="years" name="min_years" inputMode="decimal" defaultValue={shown.fields.min_years} />
        </Field>
      </div>
      <p role="status" className="text-sm text-slate-700 empty:hidden">
        {review?.note}
      </p>
      <WhenSaved then={() => setReview(null)} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton>Save requirements</SubmitButton>
        {found ? (
          <PlainButton ref={readButton} onClick={read} className={buttonClass.secondary}>
            Read the description again
          </PlainButton>
        ) : null}
        {review?.changed.length ? (
          <PlainButton
            className={buttonClass.ghost}
            onClick={() => {
              show(review.before, null);
              readButton.current?.focus(); // this button goes away
            }}
          >
            Undo
          </PlainButton>
        ) : null}
      </div>
    </ActionForm>
  );
}

/** Changes the fields without saving, so it waits while a save is running. */
function PlainButton(props: ComponentProps<"button">) {
  const { pending } = useContext(FormContext);
  return <button {...props} type="button" disabled={pending} />;
}

/** "Changed" must not stay beside "Saved.", also when the saved values are the old ones and the page does not change. */
function WhenSaved({ then }: { then: () => void }) {
  const { saved } = useContext(FormContext);
  const latest = useRef(then);
  useEffect(() => {
    latest.current = then;
  });
  useEffect(() => {
    if (saved) latest.current();
  }, [saved]);
  return null;
}
