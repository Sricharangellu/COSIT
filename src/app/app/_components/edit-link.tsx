"use client";

import { useEffect, type ReactNode } from "react";

function goTo(field: string): boolean {
  const target = document.getElementById(field);
  if (!target) return false;
  for (let box = target.closest("details"); box; box = box.parentElement?.closest("details") ?? null) box.open = true;
  target.focus();
  target.scrollIntoView({ block: "center" });
  return true;
}

/** Opens a closed <details> around the field with this id, and goes to the field. `page`: where the field is, when it is not on this one. */
export function EditLink({ field, page = "", children }: { field: string; page?: string; children: ReactNode }) {
  return (
    <a
      href={`${page}#${field}`}
      className="font-medium text-indigo-700 underline"
      onClick={(e) => {
        if (goTo(field)) e.preventDefault();
      }}
    >
      {children}
    </a>
  );
}

/** For a page that an EditLink of another one leads to: does the same once the page is there. */
export function OpenField() {
  useEffect(() => {
    if (location.hash.length > 1) goTo(decodeURIComponent(location.hash.slice(1)));
  }, []);
  return null;
}
