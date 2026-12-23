export const TZ_COOKIE = "tz";

/** Falls back to UTC when the browser hasn't reported a usable zone. */
export function safeTimeZone(value: string | null | undefined): string {
  if (!value) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return "UTC";
  }
}

/** Wall-clock time of an instant in a zone, expressed as if it were UTC. */
function wallClock(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(ms);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)!.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
}

/** Read a datetime-local value ("2026-12-22T23:00") as time in the user's zone. */
export function localToIso(value: string, timeZone: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return value;
  const asUtc = Date.parse(`${value}Z`);
  if (Number.isNaN(asUtc)) return value;
  let ms = asUtc - (wallClock(asUtc, timeZone) - asUtc);
  ms = asUtc - (wallClock(ms, timeZone) - ms); // second pass for DST boundaries
  return new Date(ms).toISOString();
}

export function dayKey(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(date);
}
