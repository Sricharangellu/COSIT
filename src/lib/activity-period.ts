import { addDays, dayStart, weekStart } from "@/lib/job-search";
import { dayKey } from "@/lib/timezone";

// The date filter that pages share. Each page decides which of its dates it means. Days are calendar days (YYYY-MM-DD) in the user's time zone. No I/O.

export const ROLLING_DAYS = [7, 14, 30, 60, 90] as const;
export const PRESETS = { this_week: "This week", this_month: "This month", last_month: "Last month", this_quarter: "This quarter", this_year: "This year" } as const;
export type CalendarUnit = "day" | "week" | "month" | "year";
export type Period =
  | { type: "last"; days: (typeof ROLLING_DAYS)[number] }
  | { type: "preset"; name: keyof typeof PRESETS }
  /** The day, week, month or year that holds this date. */
  | { type: CalendarUnit; date: string }
  | { type: "custom"; from: string; to: string }
  | { type: "all" };

export const DEFAULT_PERIOD: Period = { type: "last", days: 30 };
/** Gmail did not exist before. */
export const FIRST_DAY = "2004-04-01";
const LAST_DAY = "2099-12-31";

const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const key = (date: Date) => date.toISOString().slice(0, 10);
const isDay = (v: string | undefined): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "") && !Number.isNaN(utc(v!).getTime()) && key(utc(v!)) === v && v! >= FIRST_DAY && v! <= LAST_DAY;

/** "last:30", "preset:this_month", "week:2026-12-29", "custom:2026-12-01:2026-12-31", "all". Mirrors the check on page_filters.period. */
export function periodKey(p: Period): string {
  if (p.type === "all") return "all";
  if (p.type === "last") return `last:${p.days}`;
  if (p.type === "preset") return `preset:${p.name}`;
  return p.type === "custom" ? `custom:${p.from}:${p.to}` : `${p.type}:${p.date}`;
}

/** Null when it is no valid period. */
export function parsePeriod(value: unknown): Period | null {
  if (typeof value !== "string") return null;
  const [type, a, b, more] = value.split(":");
  if (value === "all") return { type: "all" };
  if (type === "custom") return isDay(a) && isDay(b) && a <= b && more === undefined ? { type, from: a, to: b } : null;
  if (b !== undefined) return null;
  if (type === "last") {
    const days = ROLLING_DAYS.find((d) => String(d) === a);
    return days ? { type, days } : null;
  }
  if (type === "preset") return a && Object.hasOwn(PRESETS, a) ? { type, name: a as keyof typeof PRESETS } : null;
  return (type === "day" || type === "week" || type === "month" || type === "year") && isDay(a) ? { type, date: a } : null;
}

/** First and last day, both included. Weeks begin on Monday, as in the weekly trends. Null for all time. */
export function periodDays(p: Period, today: string): { from: string; to: string } | null {
  switch (p.type) {
    case "all":
      return null;
    case "last":
      return { from: addDays(today, 1 - p.days), to: today };
    case "preset": {
      if (p.name === "this_week") return periodDays({ type: "week", date: today }, today);
      if (p.name === "this_year") return periodDays({ type: "year", date: today }, today);
      if (p.name === "this_month") return periodDays({ type: "month", date: today }, today);
      if (p.name === "last_month") return periodDays({ type: "month", date: addDays(`${today.slice(0, 7)}-01`, -1) }, today);
      const [y, m] = today.split("-").map(Number);
      const first = Math.floor((m! - 1) / 3) * 3;
      return { from: key(new Date(Date.UTC(y!, first, 1))), to: key(new Date(Date.UTC(y!, first + 3, 0))) };
    }
    case "custom":
      return { from: p.from, to: p.to };
    case "day":
      return { from: p.date, to: p.date };
    case "week": {
      const from = weekStart(p.date);
      return { from, to: addDays(from, 6) };
    }
    case "month": {
      const [y, m] = p.date.split("-").map(Number);
      return { from: `${p.date.slice(0, 7)}-01`, to: key(new Date(Date.UTC(y!, m!, 0))) };
    }
    case "year":
      return { from: `${p.date.slice(0, 4)}-01-01`, to: `${p.date.slice(0, 4)}-12-31` };
  }
}

/** The same as instants: from `start` until just before `end`. A day begins at midnight in the user's time zone. */
export function periodInstants(p: Period, now: Date, timeZone: string): { start: number; end: number } | null {
  const days = periodDays(p, dayKey(now, timeZone));
  if (!days) return null;
  return { start: Date.parse(dayStart(days.from, timeZone)), end: Date.parse(dayStart(addDays(days.to, 1), timeZone)) };
}

/** The period before (-1) or after (1). Null when there is none: rolling periods and presets, all time, the future, and before Gmail. */
export function movePeriod(p: Period, step: -1 | 1, today: string): Period | null {
  if (p.type === "all" || p.type === "last" || p.type === "preset") return null;
  const { from, to } = periodDays(p, today)!;
  const next = step === 1 ? addDays(to, 1) : addDays(from, -1);
  if (next > today || next < FIRST_DAY) return null;
  if (p.type !== "custom") return { type: p.type, date: next };
  const length = Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);
  const moved = step === 1 ? { from: next, to: addDays(next, length) } : { from: addDays(next, -length), to: next };
  return parsePeriod(`custom:${moved.from}:${moved.to}`);
}

const show = (day: string) => utc(day).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

/** "Dec 1, 2026 – Dec 31, 2026" */
export function describePeriod(p: Period, today: string): string {
  const days = periodDays(p, today);
  if (!days) return "All time";
  return days.from === days.to ? show(days.from) : `${show(days.from)} – ${show(days.to)}`;
}
