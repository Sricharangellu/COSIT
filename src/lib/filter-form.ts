import { parsePeriod } from "@/lib/activity-period";
import { checkFilters, dateRules, MAX_CHOICES, readChoices, TEXT_RULES, writeChoices, type Field, type Filter, type ListDef, type Op } from "@/lib/filters";

// What a person fills in to filter, for each field, and the conditions it makes. No I/O here. filter-panel.tsx shows it.

/**
 * `rule` is the start of a condition as in TEXT_RULES, NUMBER_RULES and dateRules(), "" for none, and KEEP for a condition from the
 * address that the panel has no control for: it stays until the person chooses something else.
 */
export type Entry = { rule: string; first: string; second: string; picked: string[]; kept: Filter[] };
export type Entries = Record<string, Entry>;
export const KEEP = "keep";
const NOTHING: Entry = { rule: "", first: "", second: "", picked: [], kept: [] };

/** `needs`: how many numbers the person enters. */
export const NUMBER_RULES = [
  { value: "min", label: "at least", needs: 1 },
  { value: "above", label: "more than", needs: 1 },
  { value: "max", label: "at most", needs: 1 },
  { value: "below", label: "less than", needs: 1 },
  { value: "between", label: "between", needs: 2 },
  { value: "empty", label: "is empty", needs: 0 },
  { value: "filled", label: "is not empty", needs: 0 },
] as const;
export const numbersNeeded = (rule: string): number => NUMBER_RULES.find((r) => r.value === rule)?.needs ?? 0;
export const dateNeeds = (field: Field, rule: string) => dateRules(field).find((r) => r.value === rule)?.needs;
export const textNeeded = (rule: string): boolean => TEXT_RULES.some((r) => r.value === rule && r.needs);

/** An empty choice, and what a field looks like before anything is chosen. */
export function emptyEntry(field: Field): Entry {
  return { ...NOTHING, rule: field.type === "text" ? "has" : field.type === "choice" ? "in" : "" };
}

function entryOf(field: Field, own: Filter[]): Entry {
  if (!own.length) return emptyEntry(field);
  const [one, two] = own as [Filter, Filter | undefined];
  const as = (rule: string, more: Partial<Entry> = {}): Entry => ({ ...NOTHING, rule, ...more });
  if (field.type === "number" && own.length === 2 && one.op === "min" && two!.op === "max") return as("between", { first: one.value, second: two!.value });
  if (own.length === 1) {
    if (field.type === "choice") return as(one.op, { picked: one.value.match(/(?:\\[\s\S]|[^\\,])+/g) ?? [] });
    if (field.type === "text" || field.type === "number" || field.type === "flag") return as(one.op, { first: one.value });
    const whole = one.value ? `${one.op}:${one.value}` : one.op;
    if (dateRules(field).some((r) => r.value === whole && !r.needs)) return as(whole);
    if (one.op === "before" || one.op === "after") return as(one.op, { first: one.value });
    const period = one.op === "in" ? parsePeriod(one.value) : null;
    if (period?.type === "custom") return as("in:custom", { first: period.from, second: period.to });
  }
  return as(KEEP, { kept: own });
}

export const entriesOf = (def: ListDef, filters: Filter[]): Entries => Object.fromEntries(def.fields.map((f) => [f.key, entryOf(f, filters.filter((x) => x.key === f.key))]));

/** One choice as it stands in `picked`: the text of the address, so that "none" and commas stay clear. */
export const choiceKey = (value: string | null): string => writeChoices([value]);
export const choiceValue = (key: string): string | null => readChoices(key)[0] ?? null;

/** So many choices of a list stand on the page at once. A person can have thousands of vendors. */
const MAX_SHOWN = 100;
/** The choices to show: those with the words in `find`, but at most 100, and always the ticked ones. `more`: how many fit and are not there. */
export function choicesShown<T extends { value: string; label: string }>(choices: T[], picked: string[], find: string): { shown: T[]; more: number } {
  const words = find.trim().toLowerCase();
  const ticked = new Set(picked);
  let fit = 0;
  let more = 0;
  const shown = choices.filter((c) => {
    const fits = c.label.toLowerCase().includes(words) && ++fit;
    if (ticked.has(c.value) || (fits && fits <= MAX_SHOWN)) return true;
    if (fits) more++;
    return false;
  });
  return { shown, more };
}

const number = (typed: string): string | null => {
  const plain = typed.replace(/[$,\s]/g, "");
  return /^\d{1,8}(\.\d{1,2})?$/.test(plain) ? String(Number(plain)) : null;
};

function conditions(field: Field, e: Entry): Filter[] | { error: string } {
  const one = (op: string, value = ""): Filter[] => [{ key: field.key, op: op as Op, value }];
  if (e.rule === KEEP) return e.kept;
  if (field.type === "choice") {
    if (!e.picked.length) return [];
    return e.picked.length > MAX_CHOICES ? { error: `Choose at most ${MAX_CHOICES}.` } : one(e.rule, e.picked.join(","));
  }
  if (!e.rule) return [];
  if (field.type === "flag") return one(e.rule);
  if (field.type === "text") {
    if (!textNeeded(e.rule)) return one(e.rule);
    // An untouched field says "contains" and nothing else.
    if (!e.first.trim()) return e.rule === "has" ? [] : { error: "Enter the text to look for." };
    return one(e.rule, e.first.trim());
  }
  if (field.type === "number") {
    if (!numbersNeeded(e.rule)) return one(e.rule);
    const [low, high] = [number(e.first), number(e.second)];
    if (low === null || (e.rule === "between" && high === null)) return { error: "Enter a number." };
    if (e.rule !== "between") return one(e.rule, low);
    return Number(low) > Number(high) ? { error: `The lowest ${field.label.toLowerCase()} is above the highest.` } : [...one("min", low), ...one("max", high!)];
  }
  const needs = dateNeeds(field, e.rule);
  if (!needs) {
    const at = e.rule.indexOf(":");
    return at < 0 ? one(e.rule) : one(e.rule.slice(0, at), e.rule.slice(at + 1));
  }
  for (const day of needs === "days" ? [e.first, e.second] : [e.first]) {
    if (!day) return { error: "Enter a date." };
    if (!parsePeriod(`day:${day}`)) return { error: "Enter a date between 2004 and 2099." };
  }
  if (needs === "day") return one(e.rule, e.first);
  return e.second < e.first ? { error: "The end cannot be before the start." } : one("in", `custom:${e.first}:${e.second}`);
}

/** The conditions, or what is wrong at which field. Never leaves one out without a word. */
export function filtersOf(def: ListDef, entries: Entries): { filters: Filter[]; errors?: undefined } | { errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const filters: Filter[] = [];
  for (const field of def.fields) {
    const result = conditions(field, entries[field.key] ?? emptyEntry(field));
    if ("error" in result) errors[field.key] = result.error;
    else filters.push(...result);
  }
  if (Object.keys(errors).length) return { errors };
  const checked = checkFilters(def, filters);
  if (!checked.ignored.length) return { filters: checked.filters };
  const over = def.fields.filter((f) => checked.ignored.includes(f.label));
  return { errors: Object.fromEntries((over.length ? over : def.fields.slice(0, 1)).map((f) => [f.key, "These are too many filters at once. Use fewer, or fewer choices."])) };
}
