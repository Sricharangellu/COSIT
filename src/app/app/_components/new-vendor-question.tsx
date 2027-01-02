"use client";

import { useContext, useEffect, useId, useRef, useState } from "react";
import { FormContext } from "@/components/form-context";
import { buttonClass, cn } from "@/components/ui";
import type { FormState } from "@/lib/validation";

type Question = NonNullable<FormState["vendorQuestion"]>;
const wide = cn(buttonClass.secondary, "w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:w-auto");

/** Asks about the name typed for a new vendor, see newVendor() in _lib/new-vendor.ts, and keeps the answer while later questions are open. */
export function NewVendorQuestion() {
  const { outcome, pending, fieldErrors } = useContext(FormContext);
  const asked = fieldErrors.vendorQuestion ? outcome?.vendorQuestion : undefined;
  const [last, setLast] = useState<Question>();
  const [closed, setClosed] = useState<Question>();
  if (asked && asked !== last) setLast(asked);
  const group = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    if (asked) heading.current?.focus();
  }, [asked]);

  // While an answer is being saved the question stays, so that the keyboard does not lose its place.
  const shown = asked ?? (pending && outcome?.vendorQuestion === last ? last : undefined);
  if (!shown || shown === closed) return outcome?.vendorAnswer ? <input type="hidden" name="$vendorAnswer" value={outcome.vendorAnswer} /> : null;
  const answer = { type: "submit", name: "$vendorAnswer", "aria-disabled": pending, onClick: (e: React.MouseEvent) => pending && e.preventDefault(), className: cn(wide, pending && "opacity-60") } as const;
  const cancel = () => {
    const input = group.current?.closest("form")?.elements.namedItem("new_vendor");
    setClosed(shown);
    if (input instanceof HTMLElement) input.focus();
  };
  return (
    <div ref={group} role="group" aria-labelledby={id} className="relative mt-3 rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
      {/* Enter in a field presses the first button of a form. This one answers nothing, so the question comes again. */}
      <button type="submit" disabled={pending} tabIndex={-1} aria-hidden="true" className="sr-only" />
      <h3 ref={heading} id={id} tabIndex={-1} data-field-error className="font-semibold outline-none">
        {shown.text}
      </h3>
      <ul className="mt-3 space-y-3 wrap-anywhere text-slate-800">
        {shown.found.map((f) => (
          <li key={f.href}>
            <p>
              <a href={f.href} target="_blank" className="font-medium underline">{f.label}<span className="sr-only"> (opens in a new tab)</span></a> · {f.about}
            </p>
            {f.use ? <button {...answer} value={f.use.value} className={cn(answer.className, "mt-2")}>{f.use.label}</button> : null}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-col gap-2 border-t border-amber-200 pt-3 sm:flex-row sm:flex-wrap">
        {shown.add ? <button {...answer} value={shown.add}>Add as a new vendor</button> : null}
        <button type="button" onClick={cancel} className={wide}>
          Cancel
        </button>
      </div>
    </div>
  );
}
