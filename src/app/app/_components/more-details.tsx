"use client";

import { useContext, useState, type ReactNode } from "react";
import { FormContext } from "@/components/form-context";

/** Fields of a form that few people need. Opens by itself when one of them has an error, so that the message can be seen. */
export function MoreDetails({ fields, startOpen, children }: { fields: string[]; startOpen: boolean; children: ReactNode }) {
  const { fieldErrors } = useContext(FormContext);
  const [open, setOpen] = useState(startOpen);
  if (!open && fields.some((f) => fieldErrors[f])) setOpen(true);
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="sm:col-span-2">
      <summary className="cursor-pointer text-sm font-medium text-indigo-700">More details</summary>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">{children}</div>
    </details>
  );
}
