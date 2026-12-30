import { describePeriod, parsePeriod, periodKey, PRESETS, type Period } from "@/lib/activity-period";
import { formatRate, type RateUnit } from "@/lib/domain";

// One filter model for the table, the board, the export and saved views. The address holds it, one parameter for each condition:
// /app/submissions?stage=in:submitted,interview&rate_unit=in:hourly&rate=min:65&follow_up=overdue&sort=-last_activity
// Different fields must all fit, and inside one list any choice is enough. filter-query.ts turns it into a query. No I/O here.

export type FieldType = "text" | "choice" | "number" | "date" | "time" | "flag"; // date: a day; time: an instant
export type Op =
  | "has" | "hasnt" | "is" // text
  | "in" | "out" // choices, and `in` for a period
  | "min" | "max" | "above" | "below" // numbers
  | "next" | "before" | "after" | "overdue" | "due" // days
  | "yes" | "no" // flags
  | "empty" | "filled";

export const OPS: Record<FieldType, readonly Op[]> = {
  text: ["has", "hasnt", "is", "empty", "filled"],
  choice: ["in", "out", "empty", "filled"],
  number: ["min", "max", "above", "below", "empty", "filled"],
  date: ["in", "next", "before", "after", "overdue", "due", "empty", "filled"],
  time: ["in", "next", "before", "after", "empty", "filled"],
  flag: ["yes", "no"],
};
const ALONE: ReadonlySet<Op> = new Set(["overdue", "due", "yes", "no", "empty", "filled"]);
const COMPARES: ReadonlySet<Op> = new Set(["min", "max", "above", "below"]);

type ColumnOf<Row> = keyof Row & string;
/** `column`: a choice that is stored in another column than the rest of its list. */
export type Option<Row = never> = {
  value: string;
  label: string;
  column?: ColumnOf<Row>;
  /** What it finds, as an or() condition, when that is no value of a column. All options of a field have one, or none. */
  when?: string;
};
export type Field<Row = never> = {
  key: string;
  label: string;
  group: string;
  type: FieldType;
  column: ColumnOf<Row>;
  /** Choices: a fixed list, or the ids of the person's records. Neither: words the person typed before. */
  options?: Option<Row>[];
  from?: "companies" | "contacts";
  /** What a choice without a value is called, such as "Not stated". It can be chosen like the others. */
  none?: string;
  /** The column holds a list. Needs `options`. */
  array?: true;
  /** Numbers are written in many ways, so only the digits count. */
  phone?: true;
  /** The choice field that says what an amount means. A comparison never goes without it. */
  unit?: string;
  /** Can lie in the future. */
  ahead?: true;
  /** Can be overdue, except for records that are over. `word`: "Overdue" or "Expired". */
  late?: { word: string; column: ColumnOf<Row>; over: string[] };
  /** A choice that means something only while this count is zero: a job that was sent has left the stages before that. */
  until?: ColumnOf<Row>;
  /** The page has its own control for it, such as tabs. It has no chip, is not in the panel, and "Clear all" keeps it. */
  outside?: true;
  /** The choice that counts while the address says nothing about this field. */
  absent?: string;
  /** Yes means: the column has a value, or is above zero. */
  flag?: "filled" | "positive";
};
export type Column<Row = never> = {
  key: string;
  label: string;
  /** In the table until the person chooses. */
  shown?: true;
  /** Cannot be hidden. */
  fixed?: true;
  /** Always in the file, never in the table. */
  exportOnly?: true;
  /** Only for sorting: never in the table and never in the file. */
  sortOnly?: true;
  /** What it sorts by. Without it, it cannot be sorted. */
  sort?: ColumnOf<Row>[];
  /** Upwards, records without a value come first. */
  emptyFirst?: true;
  /** The first press puts the newest first. */
  newest?: true;
  /** What the two directions are called, the ascending one first. Without it: "A to Z" and "Z to A", or "oldest first" and "newest first". */
  ends?: [string, string];
  /** As plain text, for the file. */
  text: (row: Row, timeZone: string) => string | null;
};
export type ListPage = "submissions" | "jobs" | "companies" | "contacts";
export type ListDef<Row = never> = {
  /** Also the table that holds the records. */
  page: ListPage;
  /** What one record is called, and several. */
  noun: [string, string];
  /** The table or view. */
  source: string;
  fields: Field<Row>[];
  columns: Column<Row>[];
  /** The key of a column that sorts, with "-" in front for the other direction. */
  defaultSort: string;
  /** Where the words of the search are looked for. */
  textColumns: ColumnOf<Row>[];
  phoneColumn?: ColumnOf<Row>;
  /** Conditions of the page itself, for or(). Never from the address. */
  always?: string[];
};

/** `value` is as in the address. Lists: readChoices() and writeChoices(). */
export type Filter = { key: string; op: Op; value: string };
export type ListState = {
  q: string;
  filters: Filter[];
  sort: string;
  page: number;
  /** Null: the usual ones. */
  columns: string[] | null;
  /** The id of a saved view, or "all". */
  view: string | null;
  /** Names of what could not be used. Show it: leaving out a condition finds more than the person asked for. */
  ignored: string[];
};

export const MAX_CONDITIONS = 20;
export const MAX_CHOICES = 50;
/** For what someone types: a value, or the search. */
export const MAX_TEXT = 100;
export const MAX_WORDS = 10;
/** All conditions together as in the address. Leaves room for the rest within the 4,000 characters of saved_views.query. */
export const MAX_LENGTH = 2500;
/** Parameters that are no fields. */
export const RESERVED = ["q", "sort", "page", "columns", "view"];

export const fieldOf = (def: ListDef, key: string): Field | undefined => def.fields.find((f) => f.key === key);

// ---------------------------------------------------------------------------
// Lists of choices: "a,b". "none" is the empty value, and a backslash makes the next character an ordinary one.
// ---------------------------------------------------------------------------
export function writeChoices(values: (string | null)[]): string {
  return values.map((v) => (v === null ? "none" : v === "none" ? "\\none" : v.replace(/[\\,]/g, "\\$&"))).join(",");
}

export function readChoices(value: string): (string | null)[] {
  const parts = value.match(/(?:\\[\s\S]|[^\\,])+/g) ?? [];
  return parts.map((p) => (p === "none" ? null : p.replace(/\\([\s\S])/g, "$1")));
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Postgres cannot store the character 0. */
const typed = (v: string) => (v.trim() && v.trim().length <= MAX_TEXT && !v.includes("\0") ? v.trim() : null);

function choice(field: Field, value: string | null): string | null | undefined {
  if (value === null) return field.none ? null : undefined;
  if (field.options) return field.options.some((o) => o.value === value) ? value : undefined;
  if (field.from) return UUID.test(value) ? value.toLowerCase() : undefined;
  return typed(value) ?? undefined;
}

/** One way to write each condition. `partly`: some choices of a list were left out. Null: not usable. */
function clean(field: Field, { key, op, value }: Filter): { filter: Filter; partly?: boolean } | null {
  const ok = (v: string | null) => (v === null ? null : { filter: { key, op, value: v } });
  if (!OPS[field.type].includes(op)) return null;
  if ((op === "overdue" || op === "due") && !field.late) return null;
  if (ALONE.has(op)) return ok(value === "" ? "" : null);
  if (field.type === "text") return ok(typed(value));
  if (field.type === "number") return ok(/^\d{1,8}(\.\d{1,2})?$/.test(value) ? String(Number(value)) : null);
  if (field.type === "choice") {
    if (op === "out" && field.options?.some((o) => o.when)) return null;
    const all = readChoices(value);
    if (all.length > MAX_CHOICES) return null;
    const good = new Set(all.map((v) => choice(field, v)).filter((v) => v !== undefined));
    if (!good.size) return null;
    const place = (v: string | null) => (v === null ? Infinity : (field.options?.findIndex((o) => o.value === v) ?? 0));
    const values = [...good].sort((a, b) => (place(a) === place(b) ? (a! < b! ? -1 : 1) : place(a) - place(b)));
    return { filter: { key, op, value: writeChoices(values) }, partly: all.some((v) => choice(field, v) === undefined) };
  }
  if (op === "in") {
    const period = parsePeriod(value);
    return ok(period && period.type !== "all" ? periodKey(period) : null);
  }
  if (op === "next") return ok(/^\d{1,3}$/.test(value) && Number(value) <= 365 ? String(Number(value)) : null);
  return ok(parsePeriod(`day:${value}`) ? value : null);
}

/**
 * The conditions that can be used, in one order, and the names of the others. Everything that reads or runs conditions goes through here.
 * Two lists for one field become one list. An amount without a unit is hourly; with an unclear unit it cannot be used.
 */
export function checkFilters(def: ListDef, given: Filter[]): { filters: Filter[]; ignored: string[] } {
  const ignored = new Set<string>();
  const leaveOut = (f: Filter) => void ignored.add(fieldOf(def, f.key)?.label ?? f.key.slice(0, 40));

  const joined: Filter[] = [];
  for (const f of given) {
    // "empty" and "filled" are choices of the list, where the field has a name for them.
    const list = fieldOf(def, f.key)?.type === "choice";
    const same: Filter = !list ? f : f.value ? (f.op === "in" || f.op === "out" ? { ...f, value: writeChoices(readChoices(f.value)) } : f) : f.op === "empty" ? { ...f, op: "in", value: "none" } : f.op === "filled" ? { ...f, op: "out", value: "none" } : f;
    const before = list && same.value ? joined.find((x) => x.key === same.key && x.op === same.op) : undefined;
    if (before) before.value += `,${same.value}`;
    else joined.push({ ...same });
  }

  let filters: Filter[] = [];
  for (const f of joined) {
    const field = fieldOf(def, f.key);
    const result = field ? clean(field, f) : null;
    if (!result || result.partly) leaveOut(f);
    if (result && !filters.some((x) => sameCondition(x, result.filter))) filters.push(result.filter);
  }

  const units = def.fields.flatMap((f) => (f.unit ? [{ amount: f.key, unit: f.unit }] : []));
  const compares = (amount: string) => (f: Filter) => f.key === amount && COMPARES.has(f.op);
  for (const { amount, unit } of units) {
    const first = filters.findIndex(compares(amount));
    if (first >= 0 && !given.some((f) => f.key === unit)) filters.splice(first, 0, { key: unit, op: "in", value: "hourly" });
  }

  let length = 0;
  filters = filters.filter((f, i) => {
    const size = encode([[f.key, conditionText(f)]]).length + 1;
    if (i >= MAX_CONDITIONS || length + size > MAX_LENGTH) {
      leaveOut(f);
      return false;
    }
    length += size;
    return true;
  });

  for (const { amount, unit } of units) {
    const about = filters.filter((f) => f.key === unit);
    if (about.length === 1 && about[0]!.op === "in" && readChoices(about[0]!.value).length === 1) continue;
    filters.filter(compares(amount)).forEach(leaveOut);
    filters = filters.filter((f) => !compares(amount)(f));
  }
  return { filters: inOrder(def, filters), ignored: [...ignored].slice(0, MAX_CONDITIONS) };
}

const sameCondition = (a: Filter, b: Filter) => a.key === b.key && a.op === b.op && a.value === b.value;

function inOrder(def: ListDef, filters: Filter[]): Filter[] {
  const place = (f: Filter) => {
    const i = def.fields.findIndex((x) => x.key === f.key);
    return i < 0 ? [def.fields.length, 0] : [i, OPS[def.fields[i]!.type].indexOf(f.op)];
  };
  return filters.toSorted((a, b) => place(a)[0]! - place(b)[0]! || place(a)[1]! - place(b)[1]! || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
}

// ---------------------------------------------------------------------------
// The address
// ---------------------------------------------------------------------------
const conditionText = (f: Filter) => (ALONE.has(f.op) ? f.op : `${f.op}:${f.value}`);
/** Commas and colons need no code in an address, and are easier to read without. */
const encode = (pairs: string[][]) => new URLSearchParams(pairs).toString().replaceAll("%2C", ",").replaceAll("%3A", ":");

export const sortColumn = (def: ListDef, sort: string) => def.columns.find((c) => c.sort && c.key === sort.replace(/^-/, ""));
export const tableColumns = (def: ListDef) => def.columns.filter((c) => !c.exportOnly && !c.sortOnly);

export function parseList(def: ListDef, params: URLSearchParams): ListState {
  const given: Filter[] = [];
  const ignored: string[] = [];
  for (const [key, text] of params) {
    if (RESERVED.includes(key)) continue;
    const at = text.indexOf(":");
    given.push({ key, op: (at < 0 ? text : text.slice(0, at)) as Op, value: at < 0 ? "" : text.slice(at + 1) });
  }
  const checked = checkFilters(def, given);

  /** The value, or null when there is none or it cannot be used. */
  const one = <T>(name: string, label: string, read: (v: string) => T | null): T | null => {
    const [text, ...more] = params.getAll(name);
    const value = text ? read(text) : null;
    if ((text && value === null) || more.length) ignored.push(label);
    return value;
  };
  const q = one("q", "Search", (v) => {
    const words = v.trim().split(/\s+/).join(" ");
    return words.length > MAX_TEXT || words.split(" ").length > MAX_WORDS || words.includes("\0") ? null : words;
  });
  const sort = one("sort", "Sorting", (v) => (sortColumn(def, v) ? v : null));
  const view = one("view", "View", (v) => (/^[a-z0-9-]{1,40}$/.test(v) ? v : null));
  const page = Number(params.get("page"));
  return {
    q: q ?? "",
    filters: checked.filters,
    sort: sort ?? def.defaultSort,
    page: Number.isInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
    columns: readColumns(def, params.get("columns"), ignored),
    view,
    ignored: [...new Set([...checked.ignored, ...ignored])],
  };
}

function readColumns(def: ListDef, text: string | null, ignored: string[]): string[] | null {
  if (!text) return null;
  const wanted = text.split(",");
  const known = tableColumns(def);
  if (wanted.some((k) => !known.some((c) => c.key === k))) ignored.push("Columns");
  const keys = known.filter((c) => c.fixed || wanted.includes(c.key)).map((c) => c.key);
  // Nothing recognised says nothing about what the person wants to see.
  if (!known.some((c) => wanted.includes(c.key))) return null;
  return keys.join() === known.filter((c) => c.fixed || c.shown).map((c) => c.key).join() ? null : keys;
}

/**
 * The part of the address after "?". One order, and what is usual is left out. Checks nothing, so that nothing disappears without a word:
 * parseList() names what cannot be used. With a view of its own the sorting is always there: "?view=<id>" alone opens the view as saved.
 */
export function writeList(def: ListDef, state: Partial<ListState>): string {
  const { q, filters = [], sort = def.defaultSort, page = 1, columns, view } = state;
  const pairs: string[][] = [];
  if (view) pairs.push(["view", view]);
  if (q) pairs.push(["q", q]);
  for (const f of inOrder(def, filters)) pairs.push([f.key, conditionText(f)]);
  if (sort !== def.defaultSort || (view && view !== "all")) pairs.push(["sort", sort]);
  if (columns) pairs.push(["columns", columns.join(",")]);
  if (page > 1) pairs.push(["page", String(page)]);
  return encode(pairs);
}

/**
 * A link to the list as `state` describes it. Always names a view, because an address without anything opens the default one.
 * Use this for every link that a page of lists makes.
 */
export const listHref = (path: string, def: ListDef, state: Partial<ListState>): string => `${path}?${writeList(def, { ...state, view: state.view ?? "all" })}`;

export function visibleColumns<Row>(def: ListDef<Row>, state: Pick<ListState, "columns">): Column<Row>[] {
  return def.columns.filter((c) => !c.exportOnly && !c.sortOnly && (c.fixed || (state.columns ? state.columns.includes(c.key) : c.shown)));
}

/** What pressing the heading of a column does: its first direction, then the other. */
export function nextSort(def: ListDef, state: Pick<ListState, "sort">, key: string): string {
  const first = def.columns.find((c) => c.key === key)?.newest ? `-${key}` : key;
  return state.sort === first ? (first === key ? `-${key}` : key) : first;
}

/** Every way to sort, in words, for a list without headings. */
export function sortOptions(def: ListDef): { value: string; label: string }[] {
  return def.columns.filter((c) => c.sort).flatMap((c) => {
    if (c.sortOnly) return [{ value: c.newest ? `-${c.key}` : c.key, label: c.label }];
    const [up, down] = c.ends ?? (c.newest ? ["oldest first", "newest first"] : ["A to Z", "Z to A"]);
    const both = [{ value: c.key, label: `${c.label}, ${up}` }, { value: `-${c.key}`, label: `${c.label}, ${down}` }];
    return c.newest ? both.reverse() : both;
  });
}

// ---------------------------------------------------------------------------
// Chips
// ---------------------------------------------------------------------------
/** Without one chip: all conditions of that field, or the search ("q"). An amount takes its unit along. */
export function without(def: ListDef, state: ListState, key: string): ListState {
  if (key === "q") return { ...state, q: "", page: 1 };
  const unit = state.filters.some((f) => f.key === key && COMPARES.has(f.op)) ? fieldOf(def, key)?.unit : undefined;
  return { ...state, filters: state.filters.filter((f) => f.key !== key && f.key !== unit), page: 1 };
}

/** "Clear all": sorting and columns stay, and what the page has its own control for. */
export const cleared = (state: ListState, def?: ListDef): ListState => ({ ...state, q: "", filters: def ? state.filters.filter((f) => fieldOf(def, f.key)?.outside) : [], page: 1 });

/** The records whose names chipsOf() needs. */
export function idsIn(def: ListDef, state: ListState): Record<"companies" | "contacts", string[]> {
  const of = (from: string) => [...new Set(state.filters.filter((f) => fieldOf(def, f.key)?.from === from).flatMap((f) => readChoices(f.value).filter((v) => v !== null)))];
  return { companies: of("companies"), contacts: of("contacts") };
}

/** One chip for each field, in words. `names`: the name of each id. An id without a name is a record that is gone. */
export function chipsOf(def: ListDef, state: ListState, names: ReadonlyMap<string, string>): { key: string; label: string }[] {
  const chips = state.q ? [{ key: "q", label: `Search: ${state.q}` }] : [];
  for (const field of def.fields) {
    const own = state.filters.filter((f) => f.key === field.key);
    if (!own.length || field.outside) continue;
    // The unit stands in the chip of its amount.
    const amount = def.fields.find((f) => f.unit === field.key);
    if (amount && state.filters.some((f) => f.key === amount.key && COMPARES.has(f.op))) continue;
    const unit = field.unit && state.filters.find((f) => f.key === field.unit)?.value;
    chips.push({ key: field.key, label: `${field.label}: ${own.map((f) => inWords(field, f, names, unit as RateUnit | undefined)).join(" and ")}` });
  }
  return chips;
}

function inWords(field: Field, { op, value }: Filter, names: ReadonlyMap<string, string>, unit?: RateUnit): string {
  const day = (d: string) => describePeriod({ type: "day", date: d }, d);
  const amount = unit ? formatRate(value, unit).replace(".00/", "/") : value;
  const days = field.type === "date" || field.type === "time";
  switch (op) {
    case "has":
    case "hasnt":
    case "is":
      return `${TEXT_RULES.find((r) => r.value === op)!.label} "${value}"`;
    case "in":
      return days ? periodInWords(parsePeriod(value)!) : list(field, value, names).join(" or ");
    case "out":
      return `none of ${list(field, value, names).join(", ")}`;
    case "min":
      return `${amount} or more`;
    case "max":
      return `${amount} or less`;
    case "above":
      return `more than ${amount}`;
    case "below":
      return `less than ${amount}`;
    case "next":
      return value === "0" ? "today" : value === "1" ? "today or tomorrow" : `in the next ${value} days`;
    case "before":
    case "after":
      return `${op} ${day(value)}`;
    case "overdue":
      return field.late!.word.toLowerCase();
    case "due":
      return `today or ${field.late!.word.toLowerCase()}`;
    case "yes":
      return "Yes";
    case "no":
      return "No";
    case "empty":
      return days ? "no date" : "is empty";
    case "filled":
      return days ? "has a date" : "is not empty";
  }
}

function list(field: Field, value: string, names: ReadonlyMap<string, string>): string[] {
  const chosen = readChoices(value);
  const words = chosen.filter((v) => v !== null).map((v) => (field.from ? (names.get(v) ?? "a record that no longer exists") : (field.options?.find((o) => o.value === v)?.label ?? v)));
  // The address sorts records by their id, which says nothing to a person.
  if (field.from) words.sort((a, b) => a.localeCompare(b, "en"));
  return chosen.includes(null) ? [...words, field.none!] : words;
}

function periodInWords(p: Period): string {
  if (p.type === "last") return `in the last ${p.days} days`;
  if (p.type === "preset") return PRESETS[p.name].toLowerCase();
  return p.type === "all" ? "any" : describePeriod(p, p.type === "custom" ? p.from : p.date);
}

/** "Two filters could not be used and were left out: Vendor, Rate." Null when all were used. */
export function ignoredText(ignored: string[]): string | null {
  if (!ignored.length) return null;
  const many = ignored.length > 1;
  return `${many ? `${ignored.length} filters` : "One filter"} could not be used and ${many ? "were" : "was"} left out: ${ignored.join(", ")}.`;
}

// ---------------------------------------------------------------------------
// The rules a panel offers. `value` is the start of a condition; `needs` says what the person still enters.
// ---------------------------------------------------------------------------
export type Rule = { value: string; label: string; needs?: "text" | "day" | "days" };
export const TEXT_RULES: Rule[] = [
  { value: "has", label: "contains", needs: "text" },
  { value: "hasnt", label: "does not contain", needs: "text" },
  { value: "is", label: "is exactly", needs: "text" },
  { value: "empty", label: "is empty" },
  { value: "filled", label: "is not empty" },
];
/** Only what makes sense for the field. "Between" is in:custom:<from>:<to>. */
export function dateRules(field: Field): Rule[] {
  return [
    ...(field.late ? [{ value: "overdue", label: field.late.word }, { value: "due", label: `Today or ${field.late.word.toLowerCase()}` }] : []),
    { value: "next:0", label: "Today" },
    ...(field.ahead ? [7, 30].map((n) => ({ value: `next:${n}`, label: `In the next ${n} days` })) : [7, 30, 90].map((n) => ({ value: `in:last:${n}`, label: `In the last ${n} days` }))),
    { value: "before", label: "Before", needs: "day" as const },
    { value: "after", label: "After", needs: "day" as const },
    { value: "in:custom", label: "Between", needs: "days" as const },
    { value: "empty", label: "No date" },
    { value: "filled", label: "Has a date" },
  ];
}
