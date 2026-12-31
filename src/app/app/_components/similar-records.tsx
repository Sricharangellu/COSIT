"use client";

import { useContext, useEffect, useId, useRef, useState } from "react";
import { FormContext } from "@/components/form-context";
import { Badge, buttonClass, cn } from "@/components/ui";
import type { FormState } from "@/lib/validation";

type Similar = NonNullable<FormState["similar"]>;
const wide = cn(buttonClass.secondary, "w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:w-auto");

/**
 * Asks about records that may be the same as the one being saved, and names the one that is exactly the same, which cannot be saved twice.
 * CompanyFields and ContactFields put it at the end of the form, above the button. `field` gets the focus after "Cancel".
 */
export function SimilarRecords({ what, field, save, adding }: { what: string; field: string; save: string; adding: boolean }) {
  const { similar, pending, fieldErrors } = useContext(FormContext);
  const [last, setLast] = useState<{ similar: Similar; refused: boolean }>();
  const [closed, setClosed] = useState<Similar>();
  // The message at the field says why, and the focus is there.
  if (similar && similar !== last?.similar) setLast({ similar, refused: field in fieldErrors });
  const group = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const refused = last?.refused ?? false;
  useEffect(() => {
    if (similar && !refused) heading.current?.focus();
  }, [similar, refused]);

  // While an answer is being saved the question stays, so that the keyboard does not lose its place.
  if (!last || !(similar || pending) || last.similar === closed) return null;
  const answer = { type: "submit", "aria-disabled": pending, onClick: (e: React.MouseEvent) => pending && e.preventDefault(), className: cn(wide, pending && "opacity-60") } as const;
  const cancel = () => {
    const input = group.current?.closest("form")?.elements.namedItem(field);
    setClosed(last.similar);
    if (input instanceof HTMLElement) input.focus();
  };
  return (
    <div ref={group} role="group" aria-labelledby={id} className="relative rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
      {/* Enter in a field presses the first button of a form. This one answers nothing, so the question comes again. */}
      <button type="submit" disabled={pending} tabIndex={-1} aria-hidden="true" className="sr-only" />
      <h3 ref={heading} id={id} tabIndex={-1} className="font-semibold outline-none">
        You {refused ? "already" : "may already"} have this {what}
      </h3>
      <p data-field-error className="mt-1">Nothing was saved{refused ? "" : " yet"}.</p>
      <ul className="mt-3 space-y-3 wrap-anywhere text-slate-800">
        {last.similar.map((s) => (
          <li key={s.href}>
            <p>
              <span className="font-medium">{s.label}</span> · {[...s.lines.slice(0, -1), s.reasons.join(" and "), ...s.lines.slice(-1)].join(" · ")} {s.archivedId ? <Badge>Archived</Badge> : null}
            </p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <a href={s.href} target="_blank" className={wide}>
                Open {s.label}<span className="sr-only"> in a new tab</span>
              </a>
              {adding && s.archivedId ? (
                <button {...answer} name="$bringBack" value={s.archivedId}>
                  Bring back {s.label}
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs">It opens in a new tab, so what you typed here stays.</p>
      <div className="mt-3 flex flex-col gap-2 border-t border-amber-200 pt-3 sm:flex-row sm:flex-wrap">
        <button type="button" onClick={cancel} className={wide}>
          Cancel
        </button>
        {refused ? null : (
          <button {...answer} name="$allowDuplicate" value="1">
            {pending ? "Saving…" : save}
          </button>
        )}
      </div>
    </div>
  );
}
