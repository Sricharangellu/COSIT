"use client";

import { useId, useState } from "react";
import { Card, Field, Input, Select, buttonClass } from "@/components/ui";
import { FIRST_DAY, PRESETS, ROLLING_DAYS, describePeriod, movePeriod, parsePeriod, periodDays, periodKey, type CalendarUnit, type Period } from "@/lib/activity-period";

const UNITS: Record<CalendarUnit, string> = { day: "Day", week: "Week", month: "Month", year: "Year" };
type Choice = { period: Period; field: string };

/**
 * Chooses a period on a calendar or by a shortcut. Nothing happens before Apply or Clear filter. The page says which of its dates it means
 * (`fields`), what applies now (`period`, `field`), and what "Clear filter" goes back to (`initial`).
 */
export function PeriodFilter({ period, field, fields, initial, today, timeZone, pending, onApply }: {
  period: string;
  field: string;
  fields: { value: string; label: string }[];
  initial: { period: string; field: string };
  today: string;
  timeZone: string;
  pending: boolean;
  onApply: (period: string, field: string) => void;
}) {
  const id = useId();
  const applied: Choice = { period: parsePeriod(period)!, field };
  const [draft, setDraft] = useState<Choice | null>(null);
  // While someone types a date, it is no valid one yet.
  const [typed, setTyped] = useState<{ from: string; to: string } | null>(null);
  const now = draft ?? applied;
  const p = now.period;
  const days = periodDays(p, today);
  const dates = typed ?? (p.type === "custom" ? { from: p.from, to: p.to } : { from: "date" in p ? p.date : "", to: "" });
  const next = typed ? null : p;
  const changed = typed !== null || (draft !== null && (periodKey(p) !== period || now.field !== field));

  const choose = (change: Partial<Choice>) => {
    setTyped(null);
    setDraft({ ...now, ...change });
  };
  const type = (dates: { from: string; to: string }) => {
    const valid = p.type === "custom" ? parsePeriod(`custom:${dates.from}:${dates.to}`) : "date" in p ? parsePeriod(`${p.type}:${dates.from}`) : null;
    if (valid) setDraft({ ...now, period: valid });
    setTyped(valid ? null : dates);
  };
  const chooseType = (value: string) => {
    const quick = parsePeriod(value);
    if (quick) return choose({ period: quick });
    const date = days && days.to < today ? days.to : today;
    choose({ period: value === "custom" ? { type: "custom", from: days?.from ?? date, to: date } : { type: value as CalendarUnit, date } });
  };
  // The choice stays in the form until the page shows it, and when applying fails.
  const apply = (c: Choice) => {
    setDraft(c);
    setTyped(null);
    onApply(periodKey(c.period), c.field);
  };
  const before = next && movePeriod(next, -1, today);
  const after = next && movePeriod(next, 1, today);

  return (
    <Card>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (next) apply({ period: next, field: now.field });
        }}
      >
        <div className="flex flex-wrap items-end gap-3">
          {fields.length > 1 ? (
            <Field label="Date" htmlFor={`${id}-field`}>
              <Select id={`${id}-field`} value={now.field} onChange={(e) => choose({ field: e.target.value })}>
                {fields.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              </Select>
            </Field>
          ) : null}
          <Field label="Period" htmlFor={`${id}-period`}>
            <Select id={`${id}-period`} value={p.type === "custom" || "date" in p ? p.type : periodKey(p)} onChange={(e) => chooseType(e.target.value)}>
              <option value="all">All time</option>
              <optgroup label="Quick">
                {ROLLING_DAYS.map((d) => <option key={d} value={`last:${d}`}>Last {d} days</option>)}
                {Object.entries(PRESETS).map(([name, label]) => <option key={name} value={`preset:${name}`}>{label}</option>)}
              </optgroup>
              <optgroup label="Calendar">
                {Object.entries(UNITS).map(([unit, label]) => <option key={unit} value={unit}>{label}</option>)}
                <option value="custom">Custom range</option>
              </optgroup>
            </Select>
          </Field>
          {"date" in p ? (
            <Field label={p.type === "day" ? "Day" : `Any day in the ${p.type}`} htmlFor={`${id}-from`}>
              <Input id={`${id}-from`} type="date" required min={FIRST_DAY} max={today} value={dates.from} onChange={(e) => type({ from: e.target.value, to: "" })} />
            </Field>
          ) : null}
          {p.type === "custom" ? (
            <>
              <Field label="From" htmlFor={`${id}-from`}>
                <Input id={`${id}-from`} type="date" required min={FIRST_DAY} max={today} value={dates.from} onChange={(e) => type({ ...dates, from: e.target.value })} />
              </Field>
              <Field label="To" htmlFor={`${id}-to`}>
                <Input id={`${id}-to`} type="date" required min={dates.from || FIRST_DAY} value={dates.to} onChange={(e) => type({ ...dates, to: e.target.value })} />
              </Field>
            </>
          ) : null}
          {p.type === "custom" || "date" in p ? (
            <div className="flex gap-2">
              <button type="button" className={buttonClass.secondary} disabled={!before} onClick={() => before && choose({ period: before })}>Previous</button>
              <button type="button" className={buttonClass.secondary} disabled={!after} onClick={() => after && choose({ period: after })}>Next</button>
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <button type="submit" className={buttonClass.primary} disabled={pending || !next}>{pending ? "Applying…" : "Apply"}</button>
          {changed ? (
            <button type="button" className={buttonClass.ghost} onClick={() => { setDraft(null); setTyped(null); }}>Cancel</button>
          ) : null}
          {period !== initial.period || field !== initial.field ? (
            <button type="button" className={buttonClass.ghost} disabled={pending} onClick={() => apply({ period: parsePeriod(initial.period)!, field: initial.field })}>Clear filter</button>
          ) : null}
          <p className="text-sm text-slate-600" aria-live="polite">
            {next ? describePeriod(next, today) : "Choose a valid date. The end cannot be before the start."}
            {next && next.type !== "all" ? <span className="text-slate-500"> ({timeZone.replaceAll("_", " ")} time)</span> : null}
            {changed && next && !pending ? <span className="text-slate-500"> · not applied yet</span> : null}
          </p>
        </div>
      </form>
    </Card>
  );
}
