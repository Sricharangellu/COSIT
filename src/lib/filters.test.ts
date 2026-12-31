import { describe, expect, it } from "vitest";
import {
  checkFilters, chipsOf, cleared, dateRules, fieldOf, idsIn, ignoredText, MAX_CONDITIONS, MAX_LENGTH, nextSort, OPS, parseList, readChoices, RESERVED, visibleColumns, without, writeChoices, writeList,
  type Filter, type ListDef, type ListState,
} from "./filters";
import { COMPANY_LIST, CONTACT_LIST, JOB_LIST, SUBMISSION_LIST } from "./list-defs";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const DEFS: ListDef[] = [SUBMISSION_LIST, JOB_LIST, COMPANY_LIST, CONTACT_LIST];
const parse = (address: string, def: ListDef = SUBMISSION_LIST) => parseList(def, new URLSearchParams(address));
const again = (address: string) => writeList(SUBMISSION_LIST, parse(address));

/** Numbers that look random and are the same on every run. */
function random(seed: number) {
  let n = seed;
  const next = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
  return { pick: <T>(from: readonly T[]) => from[Math.floor(next() * from.length)]!, below: (max: number) => Math.floor(next() * max) };
}

describe("the address", () => {
  it("is read into conditions", () => {
    const state = parse(`vendor=in:${B},${A}&stage=in:interview,submitted&rate_unit=in:hourly&rate=above:65&rtr_expires=next:30&follow_up=overdue&sort=title&page=3&q=data++engineer`);
    expect(state).toEqual({
      q: "data engineer",
      filters: [
        { key: "vendor", op: "in", value: `${A},${B}` },
        { key: "stage", op: "in", value: "submitted,interview" },
        { key: "rate", op: "above", value: "65" },
        { key: "rate_unit", op: "in", value: "hourly" },
        { key: "rtr_expires", op: "next", value: "30" },
        { key: "follow_up", op: "overdue", value: "" },
      ],
      sort: "title", page: 3, columns: null, view: null, ignored: [],
    });
  });

  it("is short and readable, in one order, without what is usual", () => {
    expect(writeList(SUBMISSION_LIST, {})).toBe("");
    expect(writeList(SUBMISSION_LIST, parse("sort=-last_activity&page=1"))).toBe("");
    expect(again("follow_up=overdue&stage=in:interview,submitted&title=has:C%2B%2B %26 C%23")).toBe("title=has:C%2B%2B+%26+C%23&stage=in:submitted,interview&follow_up=overdue");
  });

  it("with a view always says how it is sorted, because a view alone opens as saved", () => {
    expect(writeList(SUBMISSION_LIST, { view: A })).toBe(`view=${A}&sort=-last_activity`);
    expect(writeList(SUBMISSION_LIST, { view: "all" })).toBe("view=all");
  });

  it("read again gives the same state, whatever is in it", () => {
    const { pick, below } = random(7);
    const pieces = ["a", "None", "none", ",", "\\", '"', "'", "%", "_", "*", "(", ")", "&", "=", "?", "#", "+", ":", ".", " ", "é", "日本", "🙂", "%2C", "null", "or"];
    const text = () => Array.from({ length: 1 + below(6) }, () => pick(pieces)).join("");
    const value = (def: ListDef, f: Filter) => {
      const field = fieldOf(def, f.key)!;
      if (field.type === "choice") return writeChoices(Array.from({ length: 1 + below(4) }, () => (below(5) ? (field.options ? pick(field.options).value : field.from ? pick([A, B]) : text()) : null)));
      if (field.type === "number") return pick(["0", "65", "65.5", "120000", "065.50"]);
      if (field.type === "text") return text();
      if (f.op === "next") return String(below(366));
      return f.op === "in" ? pick(["last:30", "preset:last_month", "custom:2026-12-01:2027-01-31", "month:2027-02-01"]) : "2027-01-05";
    };
    let used = 0;
    for (let i = 0; i < 2000; i++) {
      const def = pick(DEFS);
      const filters = Array.from({ length: below(8) }, () => {
        const field = pick(def.fields);
        const f: Filter = { key: field.key, op: pick(OPS[field.type]), value: "" };
        return ["overdue", "due", "yes", "no", "empty", "filled"].includes(f.op) ? f : { ...f, value: value(def, f) };
      });
      const sorts = def.columns.filter((c) => c.sort).map((c) => c.key);
      const first = parse(writeList(def, { q: below(2) ? text() : "", filters, sort: pick(["", "-"]) + pick(sorts), page: 1 + below(9), columns: below(2) ? [pick(def.columns).key] : null, view: pick([null, "all", A]) }), def);
      const second = parse(writeList(def, first), def);
      expect(second).toEqual({ ...first, ignored: [] });
      expect(writeList(def, second)).toBe(writeList(def, first));
      expect(checkFilters(def, first.filters)).toEqual({ filters: first.filters, ignored: [] });
      used += first.filters.length;
    }
    expect(used).toBeGreaterThan(2000);
  });
});

describe("conditions that cannot be used", () => {
  it.each([
    ["salary=min:5", "salary"], ["workspace_id=is:x", "workspace_id"], ["constructor=has:x", "constructor"], ["__proto__=has:x", "__proto__"], ["title=like:x", "Title"], ["title=has", "Title"], ["title=has:", "Title"], ["title=has:++", "Title"],
    ["title=x", "Title"], ["title=", "Title"], ["title=has:a%00b", "Title"], [`title=has:${"x".repeat(101)}`, "Title"], ["title=empty:x", "Title"], ["stage=in:", "Status"], ["stage=in:done", "Status"], ["stage=empty", "Status"],
    ["vendor=in:1", "Vendor"], [`vendor=in:${A})`, "Vendor"], [`source=in:${"x,".repeat(51)}`, "Where you found it"], ["rate=min:x", "Rate"], ["rate=min:-1", "Rate"], ["rate=min:1e3", "Rate"], ["rate=min:1.234", "Rate"], ["rate=overdue", "Rate"],
    ["follow_up=before:2026-02-30", "Follow-up"], ["follow_up=next:366", "Follow-up"], ["follow_up=next:-1", "Follow-up"], ["follow_up=in:all", "Follow-up"], ["follow_up=in:custom:2027-01-02:2027-01-01", "Follow-up"], ["submitted=overdue", "Submitted"],
    ["exception=maybe", "Exception"], ["sort=notes", "Sorting"], ["sort=--title", "Sorting"], ["columns=salary", "Columns"], ["view=a'b", "View"], [`q=${"x".repeat(101)}`, "Search"], ["q=1+2+3+4+5+6+7+8+9+10+11", "Search"], ["q=a&q=b", "Search"],
  ])("%s is left out and named", (address, name) => {
    const state = parse(address);
    expect(state.ignored).toEqual([name]);
    expect(state).toMatchObject({ filters: [], sort: "-last_activity", columns: null, view: null });
  });

  it("does not cost the other conditions", () => {
    expect(parse("title=like:x&stage=in:submitted,done&follow_up=overdue")).toMatchObject({
      filters: [{ key: "stage", op: "in", value: "submitted" }, { key: "follow_up", op: "overdue", value: "" }], ignored: ["Title", "Status"],
    });
  });

  it("are counted in words", () => {
    expect(ignoredText([])).toBeNull();
    expect(ignoredText(["Vendor"])).toBe("One filter could not be used and was left out: Vendor.");
    expect(ignoredText(["Vendor", "Rate"])).toBe("2 filters could not be used and were left out: Vendor, Rate.");
  });
});

describe("limits", () => {
  it("takes 20 conditions and names the others", () => {
    const state = parse(Array.from({ length: 25 }, (_, i) => `title=has:word${i}`).join("&"));
    expect(state.filters).toHaveLength(MAX_CONDITIONS);
    expect(state.ignored).toEqual(["Title"]);
  });

  it("stays within what a saved view can hold", () => {
    const word = "日".repeat(100);
    const keys = ["title", "company", "reference", "link", "location", "platform", "recruiter_name"];
    const state = parse(new URLSearchParams([["q", word], ...keys.map((k) => [k, `has:${word}`])]).toString() + `&columns=${SUBMISSION_LIST.columns.map((c) => c.key).join()}`);
    expect(state.ignored).not.toEqual([]);
    expect(writeList(SUBMISSION_LIST, { filters: state.filters }).length).toBeLessThanOrEqual(MAX_LENGTH);
    expect(writeList(SUBMISSION_LIST, state).length).toBeLessThan(4000);
  });

  it("takes 50 vendors", () => {
    const ids = Array.from({ length: 50 }, (_, i) => A.slice(0, -2) + String(10 + i));
    expect(parse(`vendor=in:${ids.join()}`)).toMatchObject({ filters: [{ value: ids.join() }], ignored: [] });
  });
});

describe("choices", () => {
  it("hold any word, and the empty value", () => {
    const values = [null, "none", "Indeed, Inc", "a\\b", "\\", "x"];
    expect(readChoices(writeChoices(values))).toEqual(values);
    expect(parse(`source=in:none,\\none,Indeed\\, Inc`).filters[0]!.value).toBe("Indeed\\, Inc,\\none,none");
  });

  it("of two lists for one field are one list", () => {
    expect(parse("stage=in:offer&stage=in:submitted").filters).toEqual([{ key: "stage", op: "in", value: "submitted,offer" }]);
    expect(parse("source=in:a\\&source=in:b").filters).toEqual([{ key: "source", op: "in", value: "a,b" }]);
  });

  it("have one way to say empty", () => {
    expect(parse("vendor=empty").filters).toEqual(parse("vendor=in:none").filters);
    expect(parse("vendor=filled").filters).toEqual(parse("vendor=out:none").filters);
  });

  it("have no choice named like the empty value", () => {
    for (const def of DEFS) for (const f of def.fields) expect(f.options?.some((o) => o.value === "none") ?? false).toBe(false);
  });
});

describe("a rate and its unit", () => {
  const rate = (address: string) => ({ filters: parse(address).filters.map((f) => `${f.key}=${f.op}:${f.value}`), ignored: parse(address).ignored });
  it("is hourly when nothing is said", () => expect(rate("rate=min:65")).toEqual({ filters: ["rate=min:65", "rate_unit=in:hourly"], ignored: [] }));
  it("keeps the unit given", () => expect(rate("rate=min:90000&rate_unit=in:annual")).toEqual({ filters: ["rate=min:90000", "rate_unit=in:annual"], ignored: [] }));
  it.each(["rate_unit=in:hourly,annual", "rate_unit=out:hourly", "rate_unit=in:weekly"])("is left out with %s", (unit) => {
    const { filters, ignored } = rate(`rate=min:65&rate=max:90&${unit}`);
    expect(filters.some((f) => f.startsWith("rate="))).toBe(false);
    expect(ignored).toContain("Rate");
  });
  it("does not lose its unit to the limit", () => {
    const many = Array.from({ length: 19 }, (_, i) => `title=has:word${i}`).join("&");
    for (const address of [`${many}&rate=min:90000&rate_unit=in:annual`, `${many}&rate=min:65`]) {
      const { filters, ignored } = rate(address);
      expect(filters.some((f) => f.startsWith("rate="))).toBe(false);
      expect(ignored).toContain("Rate");
    }
  });
  it("is not needed to find those without a rate", () => expect(rate("rate=empty")).toEqual({ filters: ["rate=empty:"], ignored: [] }));
});

describe("chips", () => {
  it("names records in the order of the alphabet, whatever their ids are", () => {
    const named = new Map([[A, "Zeta"], [B, "Alpha"]]);
    expect(chipsOf(SUBMISSION_LIST, parse(`vendor=in:none,${A},${B}`), named)[0]!.label).toBe("Vendor: Alpha or Zeta or Direct application");
  });
  const names = new Map([[A, "Vendor A"], [B, "Vendor B"]]);
  const chips = (address: string) => chipsOf(SUBMISSION_LIST, parse(address), names).map((c) => c.label);
  it.each([
    [`vendor=in:${A},${B}`, "Vendor: Vendor A or Vendor B"], [`vendor=in:none,${A}`, "Vendor: Vendor A or Direct application"], [`vendor=out:${A},${B}`, "Vendor: none of Vendor A, Vendor B"],
    ["vendor=in:cccccccc-0000-4000-8000-000000000003", "Vendor: a record that no longer exists"], ["rate=min:65", "Rate: $65/hr or more"], ["rate=min:65&rate=max:90.5", "Rate: $65/hr or more and $90.50/hr or less"],
    ["rate=above:120000&rate_unit=in:annual", "Rate: more than $120,000/yr"], ["rate_unit=in:annual", "Rate type: Per year"], ["rate=empty", "Rate: is empty"], ["rtr_expires=next:30", "RTR expires: in the next 30 days"], ["rtr_expires=overdue", "RTR expires: expired"],
    ["follow_up=overdue", "Follow-up: overdue"], ["follow_up=due", "Follow-up: today or overdue"], ["follow_up=next:0", "Follow-up: today"], ["follow_up=before:2027-01-05", "Follow-up: before Jan 5, 2027"], ["follow_up=empty", "Follow-up: no date"],
    ["submitted=in:last:30", "Submitted: in the last 30 days"], ["submitted=in:preset:last_month", "Submitted: last month"], ["added=in:custom:2026-12-01:2026-12-31", "Added: Dec 1, 2026 – Dec 31, 2026"], ["added=in:month:2026-12-05", "Added: Dec 1, 2026 – Dec 31, 2026"],
    ["title=hasnt:java", 'Title: does not contain "java"'], ["stage=in:submitted,screening", "Status: Submitted or Submitted: screening"], ["exception=yes", "Exception: Yes"], ["source=in:Indeed", "Where you found it: Indeed"], ["q=data", "Search: data"],
  ])("%s", (address, label) => expect(chips(address)).toEqual([label]));

  it("can be removed one by one", () => {
    const state = parse("q=data&title=has:a&title=hasnt:b&rate=min:65&follow_up=overdue&page=4&sort=title");
    const left = (s: ListState) => writeList(SUBMISSION_LIST, s);
    expect(left(without(SUBMISSION_LIST, state, "title"))).toBe("q=data&rate=min:65&rate_unit=in:hourly&follow_up=overdue&sort=title");
    expect(left(without(SUBMISSION_LIST, state, "rate"))).toBe("q=data&title=has:a&title=hasnt:b&follow_up=overdue&sort=title");
    expect(left(without(SUBMISSION_LIST, state, "q"))).toBe("title=has:a&title=hasnt:b&rate=min:65&rate_unit=in:hourly&follow_up=overdue&sort=title");
    expect(left(cleared(state))).toBe("sort=title");
  });

  it("name the records they need", () => {
    expect(idsIn(SUBMISSION_LIST, parse(`vendor=in:none,${A}&recruiter=out:${B}`))).toEqual({ companies: [A], contacts: [B] });
  });
});

describe("columns and sorting", () => {
  const keys = (address: string) => visibleColumns(SUBMISSION_LIST, parse(address)).map((c) => c.key);
  it("start with those of the PRD", () => expect(keys("")).toEqual(["title", "company", "vendor", "recruiter", "rate", "stage", "rtr", "submitted", "follow_up", "last_activity"]));
  it("keep the job title and one order", () => expect(keys("columns=location,vendor")).toEqual(["title", "vendor", "location"]));
  it("can be the title alone", () => expect(again("columns=title")).toBe("columns=title"));
  it("are not in the address when they are the usual ones", () => expect(again(`columns=${keys("").toReversed().join()}`)).toBe(""));
  it("never show what is only for the file", () => expect(parse("columns=title,exception")).toMatchObject({ columns: ["title"], ignored: ["Columns"] }));
  it("turn around at the second press, and begin with the newest date", () => {
    const press = (sort: string, key: string) => nextSort(SUBMISSION_LIST, { sort }, key);
    expect([press("-submitted", "title"), press("title", "title"), press("-title", "title")]).toEqual(["title", "-title", "title"]);
    expect([press("title", "submitted"), press("-submitted", "submitted"), press("submitted", "submitted")]).toEqual(["-submitted", "submitted", "-submitted"]);
  });
});

describe("definitions", () => {
  it.each(DEFS.map((d) => [d.page, d] as const))("of %s fit together", (_, def) => {
    for (const list of [def.fields, def.columns]) expect(new Set(list.map((x) => x.key)).size).toBe(list.length);
    expect(def.fields.some((f) => RESERVED.includes(f.key))).toBe(false);
    expect(def.columns[0]).toMatchObject({ fixed: true });
    expect(parse(`sort=${def.defaultSort}`, def).ignored).toEqual([]);
    for (const f of def.fields) {
      if (f.array) expect(f.options!.every((o) => /^[a-z_]+$/.test(o.value))).toBe(true);
      if (f.unit) expect(fieldOf(def, f.unit)!.options!.some((o) => o.value === "hourly")).toBe(true);
      if (f.type === "flag") expect(f.flag).toBeDefined();
      // Every rule of the panel is a condition that works.
      if (f.type !== "date" && f.type !== "time") continue;
      const more = { day: ":2027-01-05", days: ":2027-01-05:2027-01-06", text: "" };
      for (const r of dateRules(f)) expect(parse(`${f.key}=${r.value}${r.needs ? more[r.needs] : ""}`, def)).toMatchObject({ filters: [{ key: f.key }], ignored: [] });
    }
  });
});

describe("conditions with their own control on the page", () => {
  const open = (query: string) => parseList(CONTACT_LIST, new URLSearchParams(query));
  it("have no chip and stay after Clear all", () => {
    const state = open("who=in:recruiters&show=in:archived&email=has:x&q=rita");
    expect(chipsOf(CONTACT_LIST, state, new Map()).map((c) => c.key)).toEqual(["q", "email"]);
    expect(writeList(CONTACT_LIST, cleared(state, CONTACT_LIST))).toBe("who=in:recruiters&show=in:archived");
  });
  it("cannot be turned round, and says so", () => {
    expect(open("who=out:recruiters&show=empty")).toMatchObject({ filters: [], ignored: ["Kind of contact", "Show"] });
  });
});
