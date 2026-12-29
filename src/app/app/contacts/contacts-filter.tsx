"use client";

import { useState, useTransition } from "react";
import { PeriodFilter } from "@/components/period-filter";
import { filterContacts } from "../filter-actions";

type Filter = { period: string; field: string };
const FIELDS = [
  { value: "created", label: "Added to COSIT" },
  { value: "last_contacted", label: "Last contact" },
  { value: "not_contacted", label: "No contact since the start" },
];

export function ContactsFilter({ current, initial, today, timeZone }: { current: Filter; initial: Filter; today: string; timeZone: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <div className="space-y-2">
      <PeriodFilter
        {...current}
        fields={FIELDS}
        initial={initial}
        today={today}
        timeZone={timeZone}
        pending={pending}
        onApply={(period, field) =>
          start(async () => {
            const result = await filterContacts(period, field).catch(() => ({ ok: false, error: "The filter was not applied. Check your connection and try again." }));
            setError(result.ok ? undefined : result.error);
          })
        }
      />
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
