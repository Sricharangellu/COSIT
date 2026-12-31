import { parsePeriod, periodDays } from "@/lib/activity-period";
import { containsText } from "@/lib/domain";
import { checkFilters, fieldOf, readChoices, type Field, type Filter, type ListDef, type ListState } from "@/lib/filters";
import { addDays, dayStart } from "@/lib/job-search";
import { dayKey } from "@/lib/timezone";

// Adds the conditions of filters.ts to a Supabase query. No I/O here.
// Everything goes through or(), where a quoted value can hold any character. Column names come from the definition, never from the address.

export type QueryContext = { now: Date; timeZone: string };
type Days = QueryContext & { today: string };

const quote = (v: string) => `"${v.replace(/[\\"]/g, "\\$&")}"`;
const oneOf = (values: string[]) => `(${values.map(quote).join(",")})`;
const all = (parts: string[]) => (parts.length === 1 ? parts[0]! : `and(${parts.join(",")})`);

/** The moment a day begins. Where the clocks go forward at midnight, as in Havana, that is 1:00, and dayStart() is an hour early. */
export function startOfDay(day: string, timeZone: string): string {
  let at = Date.parse(dayStart(day, timeZone));
  while (dayKey(new Date(at), timeZone) < day) at += 15 * 60_000;
  return new Date(at).toISOString();
}

/** Regular expressions, because `*` in a like pattern means "any text" to PostgREST. Capitals do not count, as with "contains". */
const matches = (pattern: string) => `imatch.${quote(pattern)}`;
const literal = (text: string) => text.replace(/[\\^$.|?*+()[\]{}-]/g, "\\$&");
/** As containsText(), and with `*` as typed. */
const contains = (columns: string[], text: string) => (text.includes("*") ? columns.map((c) => `${c}.${matches(literal(text))}`).join(",") : containsText(columns, text));
const isPhone = (text: string) => /^[\s\d().+-]+$/.test(text) && text.replace(/\D/g, "").length >= 4;
const digits = (text: string) => text.replace(/\D/g, "").split("").join("\\D*");

/** What fits, of which one is enough. */
function condition(field: Field, { op, value }: Filter, ctx: Days): string[] {
  const c = field.column;
  switch (op) {
    case "empty":
      return field.type === "text" ? [`${c}.is.null`, `${c}.eq.""`] : [`${c}.is.null`];
    case "filled":
      return field.type === "text" ? [all([`${c}.not.is.null`, `${c}.neq.""`])] : [`${c}.not.is.null`];
    case "yes":
      return [field.flag === "positive" ? `${c}.gt.0` : `${c}.not.is.null`];
    case "no":
      return field.flag === "positive" ? [`${c}.is.null`, `${c}.lte.0`] : [`${c}.is.null`];
    case "has":
      return [field.phone && isPhone(value) ? `${c}.${matches(digits(value))}` : contains([c], value)];
    case "hasnt":
      return [`${c}.is.null`, field.phone && isPhone(value) ? `${c}.not.${matches(digits(value))}` : contains([`${c}.not`], value)];
    case "is":
      return [`${c}.${matches(field.phone && isPhone(value) ? `^\\D*${digits(value)}\\D*$` : `^${literal(value)}$`)}`];
    case "min":
      return [`${c}.gte.${value}`];
    case "max":
      return [`${c}.lte.${value}`];
    case "above":
      return [`${c}.gt.${value}`];
    case "below":
      return [`${c}.lt.${value}`];
    case "in":
    case "out":
      return field.type === "choice" ? choices(field, op, value) : [between(field, periodDays(parsePeriod(value)!, ctx.today)!, ctx)];
    case "next":
      return [between(field, { from: ctx.today, to: addDays(ctx.today, Number(value)) }, ctx)];
    case "before":
      return [`${c}.lt.${field.type === "time" ? quote(startOfDay(value, ctx.timeZone)) : value}`];
    case "after":
      return [field.type === "time" ? `${c}.gte.${quote(startOfDay(addDays(value, 1), ctx.timeZone))}` : `${c}.gt.${value}`];
    case "overdue":
    case "due":
      return [all([`${c}.${op === "due" ? "lte" : "lt"}.${ctx.today}`, `${field.late!.column}.not.in.${oneOf(field.late!.over)}`])];
  }
}

/** Both days included. */
function between(field: Field, { from, to }: { from: string; to: string }, { timeZone }: Days): string {
  const c = field.column;
  if (field.type === "date") return all([`${c}.gte.${from}`, `${c}.lte.${to}`]);
  return all([`${c}.gte.${quote(startOfDay(from, timeZone))}`, `${c}.lt.${quote(startOfDay(addDays(to, 1), timeZone))}`]);
}

function choices(field: Field, op: "in" | "out", value: string): string[] {
  const picked = readChoices(value);
  const whole = field.options?.filter((o) => o.when && picked.includes(o.value)).map((o) => o.when!);
  if (whole?.length) return whole;
  const none = picked.includes(null);
  const byColumn = new Map<string, string[]>();
  for (const v of picked) {
    if (v === null) continue;
    const column = field.options?.find((o) => o.value === v)?.column ?? field.column;
    byColumn.set(column, [...(byColumn.get(column) ?? []), v]);
  }
  const has = (column: string, values: string[]) => (field.array ? `ov.${quote(`{${values.join(",")}}`)}` : `in.${oneOf(values)}`);
  const parts = [...byColumn];
  if (op === "in") {
    const any = [...(none ? [`${field.column}.is.null`] : []), ...parts.map(([c, v]) => `${c}.${has(c, v)}`)];
    return field.until ? any.map((a) => all([a, `${field.until}.eq.0`])) : any;
  }
  const over = field.until ? [`${field.until}.gt.0`] : [];
  // A record without a value is none of these. Only leaving out the empty ones themselves removes it.
  if (none) return [...over, all([`${field.column}.not.is.null`, ...parts.map(([c, v]) => `${c}.not.${has(c, v)}`)])];
  const kept = parts.map(([c, v]) => [`${c}.is.null`, `${c}.not.${has(c, v)}`]);
  return kept.length === 1 ? [...over, ...kept[0]!] : [...over, all(kept.map((k) => `or(${k.join(",")})`))];
}

/**
 * The query with all conditions and the search. Never runs with less than it was given: a condition that parseList() would leave out
 * is an error here, because the list would show more than the person asked for.
 */
export function applyFilters<Q extends { or(filters: string): unknown }>(query: Q, def: ListDef, state: Pick<ListState, "filters" | "q">, ctx: QueryContext): Q {
  const { filters, ignored } = checkFilters(def, state.filters);
  if (ignored.length) throw new Error("A filter could not be used");
  const days = { ...ctx, today: dayKey(ctx.now, ctx.timeZone) };
  let result = query;
  const add = (anyOf: string) => (result = result.or(anyOf) as Q);
  const usual = def.fields.filter((f) => f.absent && !filters.some((x) => x.key === f.key)).map((f): Filter => ({ key: f.key, op: "in", value: f.absent! }));
  const addFilter = (f: Filter) => add(condition(fieldOf(def, f.key)!, f, days).join(","));
  filters.forEach(addFilter);
  if (def.phoneColumn && isPhone(state.q)) add(`${contains(def.textColumns, state.q)},${def.phoneColumn}.${matches(digits(state.q))}`);
  else for (const word of state.q.split(/\s+/).filter(Boolean)) add(contains(def.textColumns, word));
  usual.forEach(addFilter);
  def.always?.forEach(add);
  return result;
}

/** Empty values last, both ways, except for `emptyFirst`. The id settles ties, so that no record is on two pages or on none. */
export function applySort<Q extends { order(column: string, options: { ascending: boolean; nullsFirst: boolean }): unknown }>(query: Q, def: ListDef, state: Pick<ListState, "sort">): Q {
  const find = (sort: string) => def.columns.find((c) => c.sort && c.key === sort.replace(/^-/, ""));
  const sort = find(state.sort) ? state.sort : def.defaultSort;
  const by = find(sort)!;
  const up = !sort.startsWith("-");
  let result = query;
  for (const column of [...by.sort!, "id"]) result = result.order(column, { ascending: column === "id" || up, nullsFirst: Boolean(by.emptyFirst) && up }) as Q;
  return result;
}
