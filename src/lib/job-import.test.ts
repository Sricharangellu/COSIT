import { describe, expect, it } from "vitest";
import { parsePay, readJobsCsv } from "./job-import";
import { factSchema, lookingForSchema, newJobSchema, parseForm, requirementsSchema } from "./validation";

const ok = (csv: string) => {
  const r = readJobsCsv(csv);
  if ("error" in r) throw new Error(r.error);
  return r;
};
const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};

describe("parsePay", () => {
  it.each([
    ["$381K – $423K • Offers Equity", { min: 381000, max: 423000, unit: "annual" }],
    ["$320,000—$405,000 USD", { min: 320000, max: 405000, unit: "annual" }],
    ["USD 254,000 to 366,000 per-year-salary", { min: 254000, max: 366000, unit: "annual" }],
    ["$168.4K – $252.6K", { min: 168400, max: 252600, unit: "annual" }],
    ["$150-200k", { min: 150000, max: 200000, unit: "annual" }],
    ["$60 - $75.50 per hour", { min: 60, max: 75.5, unit: "hourly" }],
  ])("%s", (text, pay) => expect(parsePay(text)).toEqual(pay));
  it.each(["£255,000—£325,000 GBP", "$100,000 - $120,000 CAD", "C$100,000 - C$120,000", "$60 - $75", "$5,000 - $6,000 per month", "$150K", "$100K – $120K or $140K – $160K", "100,000 - 120,000", ""])(
    "leaves %s as text",
    (text) => expect(parsePay(text)).toBeNull(),
  );
});

describe("readJobsCsv", () => {
  it("reads a file of the discovery tool", () => {
    const r = ok(
      `job_id,title,company,stage,work_mode,employment_type,salary,min_years,required_skills,preferred_skills,posted_on,open,locations,urls,description
J-1,ML Engineer,Example Labs,qualified,hybrid,FullTime,$100K – $120K,5.0,Python; SQL,',2026-12-18,yes,Oslo; Rome,https://a.test/1 https://b.test/1,"Line 1
Line 2"
J-2,Analyst,Other,discovered,unknown,unknown,unknown,unknown,',',unknown,no,unknown,,Requirements: Tableau`,
    );
    expect(r.skipped).toEqual([]);
    expect(r.ignored).toEqual(["job_id"]);
    expect(r.rows[0]).toMatchObject({
      line: 2,
      links: ["https://a.test/1", "https://b.test/1"],
      job: { stage: "qualified", work_mode: "hybrid", employment_type: "full_time", salary_min: 100000, salary_max: 120000, pay_note: "$100K – $120K", min_years: 5, skills: ["Python", "SQL"], preferred_skills: [], location: "Oslo; Rome", source_url: "https://a.test/1", more_links: ["https://b.test/1"], description: "Line 1\nLine 2", status: "open" },
    });
    // Nothing is made up for what the file does not say.
    expect(r.rows[1].job).toMatchObject({ work_mode: null, employment_type: null, salary_min: null, pay_note: null, min_years: null, location: null, posted_on: null, source_url: null, skills: ["Tableau"], status: "closed" });
  });
  it("gives a reason for every row it cannot use", () => {
    const r = ok("Title,Company,URL,Date posted\n,A,,\nDev,,,\nDev,A,javascript:alert(1),\nDev,A,,12/18/2026\nDev,A,https://a.test,2026-12-18\n");
    expect(r.rows.map((x) => x.line)).toEqual([6]);
    expect(r.skipped).toEqual([
      { line: 2, name: "A", reason: "Job title is required" },
      { line: 3, name: "Dev", reason: "Company is required" },
      { line: 4, name: "Dev, A", reason: "Enter a full link starting with https://" },
      { line: 5, name: "Dev, A", reason: "Enter a valid date" },
    ]);
  });
  it("refuses files it cannot read", () => {
    expect(readJobsCsv("")).toHaveProperty("error");
    expect(readJobsCsv("Title\nDev")).toHaveProperty("error");
    expect(readJobsCsv("Title,Company")).toHaveProperty("error");
    expect(readJobsCsv("Title,Role,Company\na,b,c")).toHaveProperty("error");
    expect(readJobsCsv(`Title,Company\n${"a,b\n".repeat(301)}`)).toHaveProperty("error");
  });
  it("shortens a long list of places", () => {
    const places = Array.from({ length: 30 }, (_, i) => `City number ${i}`).join("; ");
    const { location } = ok(`Title,Company,Locations\nDev,A,${places}`).rows[0].job;
    expect(location!.length).toBeLessThanOrEqual(120);
    expect(location).toMatch(/and 23 more$/);
  });
});

describe("forms", () => {
  it("checks the pay order and keeps an unknown type unknown", () => {
    expect(parseForm(newJobSchema, form({ title: "Dev", employment_type: "", salary_min: "200", salary_max: "100" })).error?.fieldErrors).toHaveProperty("salary_min");
    expect(parseForm(newJobSchema, form({ title: "Dev", employment_type: "" })).data).toMatchObject({ employment_type: null, company_name: null });
  });
  it("reads lists once each", () => {
    expect(parseForm(requirementsSchema, form({ skills: "Python, python\nSQL;", preferred_skills: "", min_years: "2.55" })).data).toEqual({ skills: ["Python", "SQL"], preferred_skills: [], min_years: 2.6 });
    expect(parseForm(requirementsSchema, form({ skills: "x".repeat(61), preferred_skills: "", min_years: "" })).error).toBeDefined();
  });
  const looking = { roles: "Data Analyst", levels: "senior,staff", years_experience: "", work_modes: "", min_pay: "", pay_unit: "annual", weight_role: "25", weight_skills: "25", weight_experience: "20", weight_projects: "15", weight_seniority: "10", weight_work: "5" };
  it("saves weights only when they were changed and add up", () => {
    expect(parseForm(lookingForSchema, form(looking)).data).toMatchObject({ levels: ["senior", "staff"], work_modes: [], weights: {} });
    expect(parseForm(lookingForSchema, form({ ...looking, weight_role: "30", weight_work: "0" })).data?.weights).toMatchObject({ role: 30, work: 0 });
    expect(parseForm(lookingForSchema, form({ ...looking, weight_role: "30" })).error?.error).toMatch("add up to 100");
    expect(parseForm(lookingForSchema, form({ ...looking, levels: "boss" })).error).toBeDefined();
  });
  it("does not take a skill as another kind of fact", () => expect(parseForm(factSchema, form({ kind: "skill", title: "x", skills: "" })).error).toBeDefined());
});
