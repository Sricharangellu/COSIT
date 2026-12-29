"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Select } from "@/components/ui";

/**
 * Who an activity was with. Offers the likely person for a call, email or meeting, but not for a note.
 * What the person chose themselves is never changed until the form starts again.
 */
export function WithSelect({ id, name, likely, children }: { id: string; name: string; likely: string; children: ReactNode }) {
  const ref = useRef<HTMLSelectElement>(null);
  const touched = useRef(false);
  const offered = useRef("");

  useEffect(() => {
    const select = ref.current;
    const form = select?.form;
    if (!select || !form) return;
    const offer = () => {
      const kind = new FormData(form).get("kind");
      if (touched.current) return;
      select.value = kind === "note" ? "" : likely;
      if (select.selectedIndex < 0) select.value = ""; // the list stops at 1,000 people
      offered.current = select.value;
    };
    const change = (e: Event) => {
      if (e.target === select) touched.current = true;
      else offer();
    };
    const reset = () => {
      touched.current = false;
      offered.current = "";
    };
    // Chosen before the scripts started.
    if (select.value !== offered.current) touched.current = true;
    offer();
    form.addEventListener("change", change);
    form.addEventListener("reset", reset);
    return () => {
      form.removeEventListener("change", change);
      form.removeEventListener("reset", reset);
    };
  }, [likely]);

  return (
    <Select ref={ref} id={id} name={name} defaultValue="">
      <option value="">Nobody in particular</option>
      {children}
    </Select>
  );
}
