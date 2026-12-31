"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A sentence below a list of choices that depends on what is chosen in it. It informs and never blocks. `notes`: a sentence for each value.
 * `changed`: the sentence for every value other than the saved one.
 */
export function FormNote({ field, saved = "", notes = {}, changed }: { field: string; saved?: string; notes?: Record<string, string>; changed?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [value, setValue] = useState(saved);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const read = () => {
      const input = form.elements.namedItem(field);
      if (input instanceof HTMLSelectElement) setValue(input.value);
    };
    const later = () => void setTimeout(read); // the fields are empty only after the event
    read(); // chosen before the scripts started
    form.addEventListener("change", read);
    form.addEventListener("reset", later);
    return () => {
      form.removeEventListener("change", read);
      form.removeEventListener("reset", later);
    };
  }, [field, saved]);
  const text = [notes[value], changed && value !== saved ? changed : null].filter(Boolean).join(" ");
  return (
    <p ref={ref} role="status" className="mt-1 text-xs wrap-anywhere text-amber-800 empty:hidden">
      {text}
    </p>
  );
}
