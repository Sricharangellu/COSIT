import { describe, expect, it } from "vitest";
import { choiceKey, choicesShown, choiceValue, entriesOf, filtersOf, KEEP, type Entry } from "./filter-form";
import { parseList, writeList } from "./filters";
import { LISTS, SUBMISSION_LIST } from "./list-defs";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const read = (address: string) => entriesOf(SUBMISSION_LIST, parseList(SUBMISSION_LIST, new URLSearchParams(address)).filters);
/** The panel opened on an address, with these fields changed, and what "Apply" gives. */
const apply = (address: string, changes: Record<string, Partial<Entry>> = {}) => {
  const entries = read(address);
  for (const [key, change] of Object.entries(changes)) entries[key] = { ...entries[key]!, ...change };
  const result = filtersOf(SUBMISSION_LIST, entries);
  return result.errors ?? writeList(SUBMISSION_LIST, { filters: result.filters });
};

describe("the panel", () => {
  it("opened and applied without a change keeps every condition, also those it has no control for", () => {
    for (const address of [
      "", "title=hasnt:java&company=empty", `vendor=in:${A},none&stage=out:hired,rejected`, "rate=min:65&rate=max:90&rate_unit=in:annual", "rate=above:65&rate_unit=in:hourly",
      "rtr_expires=next:30&follow_up=overdue&submitted=in:last:30", "added=in:custom:2026-01-01:2026-02-01&last_activity=before:2026-03-01", "exception=yes&source=in:a\\,b",
      // No control for these.
      "submitted=in:preset:this_month&follow_up=next:14&title=has:a&title=hasnt:b", "rate=min:1&rate=above:2&rate_unit=in:hourly", "vendor=in:none&vendor=out:" + A,
    ]) {
      const written = writeList(SUBMISSION_LIST, { filters: parseList(SUBMISSION_LIST, new URLSearchParams(address)).filters });
      expect(apply(address)).toBe(written);
    }
    expect(read("submitted=in:preset:this_month").submitted!.rule).toBe(KEEP);
  });

  it("can say the example of PRD 7.4", () => {
    expect(
      apply("", {
        title: { first: " Data Engineer " }, vendor: { picked: [A] }, stage: { picked: ["interview", "submitted"] }, rate: { rule: "above", first: "$65" }, rate_unit: { picked: ["hourly"] },
        rtr_expires: { rule: "next:30" }, follow_up: { rule: "overdue" },
      }),
    ).toBe(`title=has:Data+Engineer&vendor=in:${A}&stage=in:submitted,interview&rate=above:65&rate_unit=in:hourly&rtr_expires=next:30&follow_up=overdue`);
  });

  it("replaces a condition when something else is chosen", () => {
    expect(apply("submitted=in:preset:this_month", { submitted: { rule: "filled" } })).toBe("submitted=filled");
    expect(apply("submitted=in:preset:this_month", { submitted: { rule: "" } })).toBe("");
  });

  it("says what is wrong at the field", () => {
    expect(apply("", { rate: { rule: "min", first: "many" }, title: { rule: "is" }, added: { rule: "before" }, follow_up: { rule: "in:custom", first: "2026-02-01", second: "2026-01-01" } })).toEqual({
      rate: "Enter a number.", title: "Enter the text to look for.", added: "Enter a date.", follow_up: "The end cannot be before the start.",
    });
    expect(apply("", { rate: { rule: "between", first: "90", second: "65" } })).toEqual({ rate: "The lowest rate is above the highest." });
    expect(apply("", { rate: { rule: "between", first: "90" } })).toEqual({ rate: "Enter a number." });
    expect(apply("", { added: { rule: "after", first: "1999-01-01" } })).toEqual({ added: "Enter a date between 2004 and 2099." });
    expect(apply("", { vendor: { picked: Array.from({ length: 51 }, () => A) } })).toEqual({ vendor: "Choose at most 50." });
  });

  it("never drops a condition without a word when there are too many", () => {
    const long = "日".repeat(100);
    const all = Object.fromEntries(SUBMISSION_LIST.fields.filter((f) => f.type === "text").map((f) => [f.key, { first: long }]));
    expect(Object.values(apply("", all))[0]).toMatch(/too many filters/);
  });

  it("knows an empty choice from a word that reads the same", () => {
    expect([choiceKey(null), choiceKey("none"), choiceValue("none"), choiceValue(choiceKey("none")), choiceValue(choiceKey("a,b\\"))]).toEqual(["none", "\\none", null, "none", "a,b\\"]);
  });

  it("opens empty on every list", () => {
    for (const def of Object.values(LISTS)) expect(filtersOf(def, entriesOf(def, []))).toEqual({ filters: [] });
  });
});

describe("choicesShown", () => {
  const many = Array.from({ length: 250 }, (_, i) => ({ value: `v${i}`, label: `Vendor ${i}` }));
  const shown = (picked: string[], find = "", from = many) => {
    const { shown, more } = choicesShown(from, picked, find);
    return { values: shown.map((c) => c.value), more };
  };
  it("shows a short list whole", () => expect(shown([], "", many.slice(0, 100))).toEqual({ values: many.slice(0, 100).map((c) => c.value), more: 0 }));
  it("shows the first 100 of a long one, and says how many are left", () => {
    expect(shown([]).values).toEqual(many.slice(0, 100).map((c) => c.value));
    expect(shown([]).more).toBe(150);
  });
  it("always shows the ticked ones, each once", () => {
    expect(shown(["v3", "v249"]).values).toEqual([...many.slice(0, 100).map((c) => c.value), "v249"]);
    expect(shown(["v3", "v249"]).more).toBe(149);
  });
  it("finds in the whole list, with the ticked ones", () => {
    expect(shown([], " VENDOR 249 ")).toEqual({ values: ["v249"], more: 0 });
    expect(shown(["v7"], "249")).toEqual({ values: ["v7", "v249"], more: 0 });
    expect(shown(["v7"], "nobody")).toEqual({ values: ["v7"], more: 0 });
  });
  it("limits what it finds too, and does not count a ticked one as a match", () => {
    expect(shown([], "vendor").more).toBe(150);
    expect(shown(["v200"], "vendor 1")).toMatchObject({ more: 11 });
  });
});
