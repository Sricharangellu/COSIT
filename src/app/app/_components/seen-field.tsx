"use client";

import { useContext, useLayoutEffect, useRef, useState } from "react";
import { FormContext } from "@/components/form-context";
import type { FormState } from "@/lib/validation";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Texts = Record<string, string>;

const same = (a: string | undefined, b: string) => a !== undefined && a.replace(/\r\n?/g, "\n").trim() === b.replace(/\r\n?/g, "\n").trim();
/** The saved value, as the page shows it. React keeps it up to date in a text field. A list does not have it, so lists carry `data-saved`. */
const savedIn = (control: Control) => (control instanceof HTMLSelectElement ? (control.dataset.saved ?? "") : control.defaultValue);

/**
 * The hidden field "$seen" of an edit form, which says what the person saw (src/lib/seen.ts). The page can bring in newer values at any time,
 * also after another action on it. A field the person did not touch then follows. One with something typed in it keeps that text, and its old
 * fingerprint with it, so that the next save is refused instead of overwriting what they never saw.
 */
export function SeenField({ seen }: { seen: string }) {
  const { outcome } = useContext(FormContext);
  const [first] = useState(seen); // later ones go through the effect below
  const input = useRef<HTMLInputElement>(null);
  const known = useRef<{ held: Texts; shown: Texts; submitted: Texts; sent: Texts; outcome?: FormState } | null>(null);

  const controls = () => {
    const form = input.current?.form;
    const of = (name: string) => form?.elements.namedItem(name);
    return Object.keys(JSON.parse(seen) as Texts).flatMap((name) => {
      const control = of(name);
      return control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement ? [[name, control] as const] : [];
    });
  };

  useLayoutEffect(() => {
    const field = input.current!;
    const next = JSON.parse(seen) as Texts;
    known.current ??= {
      held: JSON.parse(field.value) as Texts, // a browser that restores what was typed before a reload restores this with it
      shown: Object.fromEntries(controls().map(([name, control]) => [name, savedIn(control)])),
      submitted: {},
      sent: {},
      outcome,
    };
    const k = known.current;
    const newOutcome = k.outcome !== outcome;
    k.outcome = outcome;
    if (newOutcome && outcome?.ok) k.sent = k.submitted;
    for (const [name, control] of controls()) {
      const told = newOutcome ? outcome?.seen?.[name] : undefined;
      if (told !== undefined) {
        // The message has just named this field. A list shows the newer choice. A text stays, and the next save may replace the newer one.
        if (control instanceof HTMLSelectElement) k.shown[name] = control.value;
        else if (!same(k.shown[name], control.value) && !same(k.sent[name], control.value)) k.held[name] = told;
      }
      if (next[name] === k.held[name]) continue;
      const saved = savedIn(control);
      const untouched = [k.shown[name], k.sent[name], saved].some((text) => same(text, control.value));
      // Typed while this very text was being saved: nothing to warn about.
      if (!untouched && !same(k.sent[name], saved)) continue;
      if (untouched && !same(saved, control.value)) control.value = saved;
      k.held[name] = next[name]!;
      k.shown[name] = saved;
      delete k.sent[name];
    }
    // Columns that this form does not show.
    for (const name of Object.keys(next)) if (!(name in k.shown)) k.held[name] = next[name]!;
    field.value = JSON.stringify(k.held);
  });

  useLayoutEffect(() => {
    const form = input.current!.form!;
    const remember = () => void (known.current!.submitted = Object.fromEntries(controls().map(([name, control]) => [name, control.value])));
    form.addEventListener("submit", remember);
    return () => form.removeEventListener("submit", remember);
  });

  return <input ref={input} type="hidden" name="$seen" defaultValue={first} />;
}
