"use client";

import type { ReactNode } from "react";

/** Opens a closed <details> around the field with this id, and goes to the field. */
export function EditLink({ field, children }: { field: string; children: ReactNode }) {
  return (
    <a
      href={`#${field}`}
      className="font-medium text-indigo-700 underline"
      onClick={(e) => {
        const target = document.getElementById(field);
        if (!target) return;
        e.preventDefault();
        for (let box = target.closest("details"); box; box = box.parentElement?.closest("details") ?? null) box.open = true;
        target.focus();
        target.scrollIntoView({ block: "center" });
      }}
    >
      {children}
    </a>
  );
}
