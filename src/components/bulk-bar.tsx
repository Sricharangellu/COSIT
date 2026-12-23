"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui";

/** Buttons for the checkboxes that point at this form with form={id}. */
export function BulkBar({
  id,
  action,
  canComplete = false,
}: {
  id: string;
  action: (formData: FormData) => Promise<void>;
  canComplete?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <form id={id} action={action} onSubmit={() => setAsking(false)} className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-slate-500">With selected:</span>
      {canComplete ? (
        <button type="submit" name="intent" value="complete" className={buttonClass.secondary}>
          Mark done
        </button>
      ) : null}
      {asking ? (
        <>
          <button type="submit" name="intent" value="delete" className={buttonClass.danger}>
            Confirm delete
          </button>
          <button type="button" onClick={() => setAsking(false)} className={buttonClass.ghost}>
            Cancel
          </button>
        </>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className={buttonClass.danger}>
          Delete
        </button>
      )}
    </form>
  );
}
