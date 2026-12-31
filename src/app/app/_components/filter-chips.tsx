"use client";

import { buttonClass } from "@/components/ui";
import { FILTER_BUTTON_ID, useList } from "./list-nav";

const chipId = (key: string) => `remove-filter-${key}`;

/** The filters in use, one for each field, and a way to take each one out. `href`: the list without it. */
export function FilterChips({ chips, clear }: { chips: { key: string; label: string; href: string }[]; clear: string }) {
  const { go, pending } = useList();
  if (!chips.length) return null;
  return (
    <ul aria-label="Filters in use" className="flex flex-wrap items-center gap-2">
      {chips.map((c, i) => (
        <li key={c.key} className="inline-flex max-w-full min-w-0 items-center rounded-full bg-indigo-50 pl-3 text-sm text-indigo-900 ring-1 ring-indigo-200 ring-inset">
          <span className="min-w-0 py-1 wrap-anywhere">{c.label}</span>
          <button
            type="button"
            id={chipId(c.key)}
            aria-label={`Remove filter: ${c.label}`}
            disabled={pending}
            onClick={() => go(c.href, { focus: chips[i + 1] || chips[i - 1] ? chipId((chips[i + 1] ?? chips[i - 1])!.key) : FILTER_BUTTON_ID })}
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-base hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            <span aria-hidden>×</span>
          </button>
        </li>
      ))}
      <li>
        <button type="button" disabled={pending} onClick={() => go(clear, { focus: FILTER_BUTTON_ID })} className={buttonClass.ghost}>
          Clear all
        </button>
      </li>
    </ul>
  );
}
