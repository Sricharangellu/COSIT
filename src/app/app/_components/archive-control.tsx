"use client";

import { useEffect, useRef } from "react";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import type { FormState } from "@/lib/validation";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

/** "Archive" with its question, or since when a record is archived and "Bring back". `archivedOn` is ready to show. */
export function ArchiveControl({ action, id, question, archivedOn }: { action: Action; id: string; question: string; archivedOn: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(archivedOn);
  useEffect(() => {
    if (before.current === archivedOn) return;
    before.current = archivedOn;
    box.current?.querySelector("button")?.focus(); // the button that was pressed is gone
  }, [archivedOn]);
  return (
    <div ref={box} className="flex flex-wrap items-center gap-3">
      <p role="status" className="text-sm text-slate-600 empty:hidden">
        {archivedOn ? `Archived on ${archivedOn}.` : null}
      </p>
      {archivedOn ? (
        <ActionForm action={action}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="$archive" value="0" />
          <SubmitButton variant="secondary" pendingText="Bringing back…">Bring back</SubmitButton>
        </ActionForm>
      ) : (
        <ConfirmButton action={action} fields={{ id, $archive: "1" }} label="Archive" variant="secondary" confirmText={question} pendingText="Archiving…" />
      )}
    </div>
  );
}
