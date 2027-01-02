import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { applyFilters, applySort, startOfDay } from "./filter-query";
import { parseList, writeList, type ListDef } from "./filters";
import { COMPANY_LIST, CONTACT_LIST, JOB_LIST, LISTS, SUBMISSION_LIST } from "./list-defs";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const NOW = new Date("2026-12-29T03:00:00Z"); // still the 28th in Chicago

let asked: URL;
const supabase = createClient("http://stand-in.invalid", "test", {
  global: {
    fetch: async (url) => {
      asked = new URL(String(url));
      return new Response("[]", { headers: { "content-type": "application/json" } });
    },
  },
  auth: { persistSession: false },
});

/** The parameters the real client would send for this address. */
async function sent(address: string, { def = SUBMISSION_LIST as ListDef, timeZone = "America/Chicago", now = NOW } = {}): Promise<[string, string][]> {
  const state = parseList(def, new URLSearchParams(address));
  const { error } = await applySort(applyFilters(supabase.from(def.source).select("id"), def, state, { now, timeZone }), def, state);
  expect(error).toBeNull();
  return [...asked.searchParams];
}
const conditions = async (...args: Parameters<typeof sent>) => (await sent(...args)).filter(([k]) => k !== "select" && k !== "order").map(([k, v]) => `${k}=${v}`);

describe("the example of PRD 7.4", () => {
  it("asks for exactly these records", async () => {
    const address = `title=has:Data+Engineer&vendor=in:${A},${B}&stage=in:submitted,interview&rate_unit=in:hourly&rate=above:65&rtr_expires=next:30&follow_up=overdue`;
    await sent(address);
    const parts = [
      "select=id",
      `or=(job_title.ilike."%Data Engineer%")`,
      `or=(vendor_id.in.("${A}","${B}"))`,
      `or=(pipeline_stage.in.("submitted","interview"))`,
      "or=(rate.gt.65)",
      `or=(rate_unit.in.("hourly"))`,
      "or=(and(rtr_expires_on.gte.2026-12-28,rtr_expires_on.lte.2027-01-27))",
      `or=(and(follow_up_on.lt.2026-12-28,pipeline_stage.not.in.("hired","rejected","withdrawn")))`,
      "order=last_activity_at.desc.nullslast,id.asc.nullslast",
    ];
    expect(asked.pathname).toBe("/rest/v1/submission_list");
    expect(asked.search).toBe(`?${new URLSearchParams(parts.map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)]))}`);
    // The table, the board and the file read the same address, and a saved view what writeList() makes of it.
    const first = asked.search;
    await sent(writeList(SUBMISSION_LIST, parseList(SUBMISSION_LIST, new URLSearchParams(address))));
    expect(asked.search).toBe(first);
  });
});

describe("conditions", () => {
  it.each([
    ["title=hasnt:java", `or=(job_title.is.null,job_title.not.ilike."%java%")`],
    ["title=is:C%2B%2B Dev. (IT)", String.raw`or=(job_title.imatch."^C\\+\\+ Dev\\. \\(IT\\)$")`],
    ["title=empty", `or=(job_title.is.null,job_title.eq."")`],
    ["title=filled", `or=(and(job_title.not.is.null,job_title.neq.""))`],
    [`vendor=in:none,${A}`, `or=(vendor_id.is.null,vendor_id.in.("${A}"))`],
    ["vendor=in:none", "or=(vendor_id.is.null)"],
    [`vendor=out:${A}`, `or=(vendor_id.is.null,vendor_id.not.in.("${A}"))`],
    [`vendor=out:none,${A}`, `or=(and(vendor_id.not.is.null,vendor_id.not.in.("${A}")))`],
    ["vendor=out:none", "or=(vendor_id.not.is.null)"],
    ["stage=in:offer,screening", `or=(pipeline_stage.in.("offer"),status.in.("screening"))`],
    ["stage=out:offer,screening", `or=(and(or(pipeline_stage.is.null,pipeline_stage.not.in.("offer")),or(status.is.null,status.not.in.("screening"))))`],
    ["activity=in:call,email", `or=(activity_kinds.ov."{call,email}")`],
    ["activity=out:call", `or=(activity_kinds.is.null,activity_kinds.not.ov."{call}")`],
    ["rate=empty", "or=(rate.is.null)"],
    ["exception=yes", "or=(duplicate_reason.not.is.null)"],
    ["exception=no", "or=(duplicate_reason.is.null)"],
    ["follow_up=due", `or=(and(follow_up_on.lte.2026-12-28,pipeline_stage.not.in.("hired","rejected","withdrawn")))`],
    ["follow_up=before:2027-01-05", "or=(follow_up_on.lt.2027-01-05)"],
    ["follow_up=after:2027-01-05", "or=(follow_up_on.gt.2027-01-05)"],
    ["recruiter_phone=has:(555) 12", String.raw`or=(recruiter_phone.imatch."5\\D*5\\D*5\\D*1\\D*2")`],
    ["recruiter_phone=is:555-12", String.raw`or=(recruiter_phone.imatch."^\\D*5\\D*5\\D*5\\D*1\\D*2\\D*$")`],
    ["recruiter_phone=has:ext", `or=(recruiter_phone.ilike."%ext%")`],
  ])("%s", async (address, expected) => expect(await conditions(address)).toEqual([expected]));

  it("of one field are both needed", async () => {
    expect(await conditions("rate=min:65&rate=max:90")).toEqual(["or=(rate.gte.65)", "or=(rate.lte.90)", `or=(rate_unit.in.("hourly"))`]);
  });

  it("on whether a job has submissions", async () => {
    expect(await conditions("has_submissions=yes", { def: JOB_LIST })).toEqual(["or=(submission_count.gt.0)"]);
    expect(await conditions("has_submissions=no", { def: JOB_LIST })).toEqual(["or=(submission_count.is.null,submission_count.lte.0)"]);
  });

  it("on the stage of a job, which ends when it is sent", async () => {
    expect(await conditions("stage=in:approved", { def: JOB_LIST })).toEqual([`or=(and(stage.in.("approved"),sent_count.eq.0))`]);
    expect(await conditions("stage=out:approved", { def: JOB_LIST })).toEqual([`or=(sent_count.gt.0,stage.is.null,stage.not.in.("approved"))`]);
  });

  it("from the search: every word, in any column", async () => {
    expect(await conditions("q=rita+acme", { def: CONTACT_LIST })).toEqual([...["rita", "acme"].map((w) => `or=(${["full_name", "email", "title", "company_name", "linkedin_url", "notes"].map((c) => `${c}.ilike."%${w}%"`).join()})`), "or=(archived_at.is.null)"]);
    expect((await conditions("q=555-1234", { def: CONTACT_LIST }))[0]).toMatch(/notes\.ilike\."%555-1234%",phone\.imatch\."5/);
  });

  it("that were not checked stop the query instead of finding more", () => {
    const run = (filters: { key: string; op: "is" | "in" | "min"; value: string }[]) => () => applyFilters(supabase.from("x").select(), SUBMISSION_LIST, { q: "", filters }, { now: NOW, timeZone: "UTC" });
    expect(run([{ key: "workspace_id", op: "is", value: "x" }])).toThrow("could not be used");
    expect(run([{ key: "vendor", op: "in", value: "1),id.not.is.null" }])).toThrow("could not be used");
    expect(run([{ key: "rate", op: "min", value: "1" }, { key: "rate_unit", op: "in", value: "hourly,annual" }])).toThrow("could not be used");
  });
});

describe("typed text stays inside its condition", () => {
  /** Reads one value as PostgREST does: quoted, with a backslash in front of a quote or a backslash. What follows must be the end. */
  function unquote(text: string, start: string, end: string): string {
    expect(text.startsWith(`${start}"`)).toBe(true);
    let i = start.length + 1;
    let value = "";
    for (; text[i] !== '"'; i++) {
      if (text[i] === "\\") i++;
      expect(i).toBeLessThan(text.length);
      value += text[i];
    }
    expect(text.slice(i + 1)).toBe(end);
    return value;
  }
  const like = (pattern: string) => pattern.slice(1, -1).replace(/\\(.)/g, "$1");
  const NASTY = ['",id.not.is.null,title.ilike."', "a,b", "a)", "(a", "and(a.eq.1)", "\\", '\\"', '"', "100%", "a_b", "%", "'; drop table jobs; --", "&or=(id.not.is.null)", "{a}", "null", "x.y:z", "日本 🙂"];

  it.each(NASTY)("%s", async (text) => {
    const as = async (op: string) => {
      const all = await conditions(new URLSearchParams({ title: `${op}:${text}` }).toString());
      expect(all).toHaveLength(1);
      return all[0]!;
    };
    const pattern = unquote(await as("has"), "or=(job_title.ilike.", ")");
    expect(like(pattern)).toBe(text);
    expect(pattern.slice(1, -1).replace(/\\./g, "")).not.toMatch(/[%_]/);
    expect(like(unquote(await as("hasnt"), "or=(job_title.is.null,job_title.not.ilike.", ")"))).toBe(text);
    expect(new RegExp(unquote(await as("is"), "or=(job_title.imatch.", ")"), "i").test(text)).toBe(true);
    const own = await conditions(new URLSearchParams({ source: `in:${text.replace(/[\\,]/g, "\\$&")}` }).toString());
    expect(unquote(own[0]!, "or=(source.in.(", "))")).toBe(text);
  });

  it("also with a star, which a like pattern cannot hold", async () => {
    expect(await conditions("title=has:C*")).toEqual([String.raw`or=(job_title.imatch."C\\*")`]);
    expect(await conditions("title=hasnt:C*")).toEqual([String.raw`or=(job_title.is.null,job_title.not.imatch."C\\*")`]);
  });

  it("keeps the longest request within 16 KB", async () => {
    const word = "日".repeat(100);
    await sent(new URLSearchParams([["q", '"'.repeat(100)], ...SUBMISSION_LIST.fields.filter((f) => f.type === "text").map((f) => [f.key, `hasnt:${word}`])]).toString());
    expect(asked.href.length).toBeLessThan(16_000);
  });
});

describe("days", () => {
  it.each([
    ["added=next:0", "America/Chicago", "2026-12-28T06:00:00.000Z", "2026-12-29T06:00:00.000Z"],
    ["added=next:0", "Asia/Kolkata", "2026-12-28T18:30:00.000Z", "2026-12-29T18:30:00.000Z"],
    ["added=in:last:7", "America/Chicago", "2026-12-22T06:00:00.000Z", "2026-12-29T06:00:00.000Z"],
    // Clocks go forward (23 hours) and back (25 hours), also at midnight itself.
    ["added=in:day:2026-03-08", "America/Chicago", "2026-03-08T06:00:00.000Z", "2026-03-09T05:00:00.000Z"],
    ["added=in:day:2026-11-01", "America/Chicago", "2026-11-01T05:00:00.000Z", "2026-11-02T06:00:00.000Z"],
    ["added=in:day:2026-03-08", "America/Havana", "2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z"],
    ["added=in:day:2026-11-01", "America/Havana", "2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z"],
  ])("%s in %s", async (address, timeZone, from, to) => {
    expect(await conditions(address, { timeZone })).toEqual([`or=(and(created_at.gte."${from}",created_at.lt."${to}"))`]);
  });

  it("before and after leave out the day itself", async () => {
    expect(await conditions("added=before:2026-03-08")).toEqual([`or=(created_at.lt."2026-03-08T06:00:00.000Z")`]);
    expect(await conditions("added=after:2026-03-08")).toEqual([`or=(created_at.gte."2026-03-09T05:00:00.000Z")`]);
  });

  it("follow one another without a gap", () => {
    for (const zone of ["America/Havana", "America/Santiago", "Asia/Beirut", "Africa/Cairo", "Europe/London", "Australia/Lord_Howe", "UTC"]) {
      for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 86_400_000) {
        const day = new Date(t).toISOString().slice(0, 10);
        const start = Date.parse(startOfDay(day, zone));
        const shown = (at: number) => new Date(at).toLocaleDateString("en-CA", { timeZone: zone });
        expect([zone, shown(start), shown(start - 1) < day]).toEqual([zone, day, true]);
      }
    }
  });
});

describe("sorting", () => {
  const order = async (address: string) => (await sent(address)).find(([k]) => k === "order")![1];
  it("puts empty values last both ways, and settles ties", async () => {
    expect(await order("sort=company")).toBe("company_name.asc.nullslast,id.asc.nullslast");
    expect(await order("sort=-stage")).toBe("status.desc.nullslast,rtr.desc.nullslast,pipeline_stage.desc.nullslast,id.asc.nullslast");
  });
  it("never takes a column from the address", async () => {
    expect(await order("sort=-notes")).toBe("last_activity_at.desc.nullslast,id.asc.nullslast");
  });
});

describe("in use, archived and recruiters", () => {
  const used = "or=(archived_at.is.null)";
  it("leaves out what is archived until the address says otherwise", async () => {
    expect(await conditions("", { def: COMPANY_LIST })).toEqual([used]);
    expect(await conditions("kind=in:vendor", { def: COMPANY_LIST })).toEqual(['or=(kind.in.("vendor"))', used]);
    expect(await conditions("show=in:archived", { def: COMPANY_LIST })).toEqual(["or=(archived_at.not.is.null)"]);
    expect(await conditions("show=in:used,archived", { def: CONTACT_LIST })).toEqual(["or=(archived_at.is.null,archived_at.not.is.null)"]);
  });
  it("a recruiter is someone at a vendor, who handles a submission, or whose title says so while the company is not known", async () => {
    expect(await conditions("who=in:recruiters&show=in:archived", { def: CONTACT_LIST })).toEqual(["or=(company_kind.eq.vendor,submission_count.gt.0,and(company_id.is.null,or(title.ilike.*recruit*,title.ilike.*sourcer*,title.ilike.*talent acquisition*)))", "or=(archived_at.not.is.null)"]);
  });
  it("adds the conditions of the page itself", async () => {
    expect(await conditions("", { def: { ...CONTACT_LIST, always: ["last_contacted_at.is.null"] } })).toEqual([used, "or=(last_contacted_at.is.null)"]);
  });
  it("puts those who were never contacted first, when that is what is asked", () => {
    const order = vi.fn();
    const query = { order: (...given: unknown[]) => (order(...given), query) };
    applySort(query, LISTS.contacts_waiting, { sort: LISTS.contacts_waiting.defaultSort });
    expect(order.mock.calls[0]).toEqual(["last_contacted_at", { ascending: true, nullsFirst: true }]);
  });
});
