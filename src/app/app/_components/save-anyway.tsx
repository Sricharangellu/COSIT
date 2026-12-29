"use client";

import { useContext } from "react";
import { FormContext } from "@/components/form-context";
import { buttonClass } from "@/components/ui";

/** Shown inside a submission form when the action asks before saving a duplicate. See askBeforeDuplicate() in _lib/action-helpers.ts. */
export function SaveAnyway() {
  const { duplicate, duplicateStatus } = useContext(FormContext).fieldErrors;
  if (!duplicate) return null;
  return (
    <div role="alert" className="mt-3 text-sm text-red-700">
      <p data-field-error>{duplicate}</p>
      {/* Carries the chosen status: a list that saves at once already shows the old one again. */}
      <button type="submit" name="$allowDuplicate" value={duplicateStatus} className={`mt-2 ${buttonClass.secondary}`}>
        Save anyway
      </button>
    </div>
  );
}
