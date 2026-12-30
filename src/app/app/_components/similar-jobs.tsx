"use client";

import { useContext, useEffect, useId, useRef, useState } from "react";
import { FormContext } from "@/components/form-context";
import { buttonClass, cn } from "@/components/ui";
import type { SimilarRecord } from "@/lib/validation";

const wide = "w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:w-auto";
const secondary = cn(buttonClass.secondary, wide);

/** Asks about jobs that may be the same as the one being saved. JobFields puts it at the end of the form, above the button. */
export function SimilarJobs({ editing = false }: { editing?: boolean }) {
  const { similar, pending } = useContext(FormContext);
  const [last, setLast] = useState<SimilarRecord[]>();
  const [closed, setClosed] = useState<SimilarRecord[]>();
  if (similar && similar !== last) setLast(similar);
  const group = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    if (similar) heading.current?.focus();
  }, [similar]);

  // While an answer is being saved the question stays, so that the keyboard does not lose its place.
  const shown = similar ?? (pending ? last : undefined);
  if (!shown || shown === closed) return null;
  const answer = { type: "submit", "aria-disabled": pending, onClick: (e: React.MouseEvent) => pending && e.preventDefault(), className: cn(secondary, pending && "opacity-60") } as const;
  const cancel = () => {
    const title = group.current?.closest("form")?.elements.namedItem("title");
    setClosed(shown);
    if (title instanceof HTMLElement) title.focus();
  };
  return (
    <div ref={group} role="group" aria-labelledby={id} className="relative rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
      {/* Enter in a field presses the first button of a form. This one answers nothing, so the question comes again. */}
      <button type="submit" disabled={pending} tabIndex={-1} aria-hidden="true" className="sr-only" />
      <h3 ref={heading} id={id} tabIndex={-1} className="font-semibold outline-none">
        You may already have this job
      </h3>
      <p data-field-error className="mt-1">Nothing was saved yet.</p>
      <ul className="mt-3 space-y-4 wrap-anywhere text-slate-800">
        {shown.map((s) => (
          <li key={s.href}>
            <p>{s.strong ? "Very likely the same job" : "Could be the same job"}</p>
            <p className="font-medium">{s.label}</p>
            <p>
              Matches: {s.reasons.join(", ")}.{s.differs ? ` ${s.differs}` : ""}
            </p>
            <p>{s.lines.length ? `Submissions: ${s.lines.join("; ")}` : "No submissions yet"}</p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <a href={s.href} target="_blank" className={secondary}>
                Open this job<span className="sr-only">: {s.label}, in a new tab</span>
              </a>
              {s.addLinkTo ? (
                <button {...answer} name="$addLinkTo" value={s.addLinkTo}>
                  Same job: add the link to it
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs">It opens in a new tab, so what you typed here stays.</p>
      <div className="mt-3 flex flex-col gap-2 border-t border-amber-200 pt-3 sm:flex-row sm:flex-wrap">
        <button {...answer} name="$allowDuplicate" value="1">
          {pending ? "Saving…" : editing ? "Save anyway" : "Save as a new job"}
        </button>
        <button type="button" onClick={cancel} className={secondary}>
          Cancel
        </button>
      </div>
    </div>
  );
}
