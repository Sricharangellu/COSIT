import { describe, expect, it } from "vitest";
import { bestFirst, DEFAULT_WEIGHTS, levelOf, roleMatch, scoreJob, skillKey, understand, type Me, type Posting, withScores } from "./job-score";

// Invented data. The same cases as the discovery tool, so both give the same results.
const ROLES = ["AI Engineer", "Machine Learning Engineer", "LLM Engineer", "Python Backend Engineer"];
const JD = `About us
We use Rust everywhere.
Requirements
5+ years of experience building software
Strong Python and PyTorch
Nice to have
Kubernetes or JAX, 10 years of experience in anything
Benefits
401k that vests over 4 years. We do not offer visa sponsorship.`;
const me: Me = { roles: ROLES, levels: ["senior"], years: 6, skills: ["python", "PyTorch"], projects: [{ name: "Demo", skills: ["Python"] }], work_modes: ["remote"], min_pay: null, pay_unit: "annual", weights: DEFAULT_WEIGHTS };
const nobody: Me = { ...me, roles: [], levels: [], years: null, skills: [], projects: [], work_modes: [] };
const job = (over: Partial<Posting> = {}): Posting => {
  const r = understand(over.description ?? JD);
  return { title: "Senior ML Engineer", skills: r.required, preferred_skills: r.preferred, min_years: r.years, work_mode: "remote", salary_max: null, salary_unit: "annual", description: JD, ...over };
};

describe("understand", () => {
  it("reads the posting", () => {
    expect(understand(JD)).toEqual({ required: ["PyTorch", "Python"], preferred: ["JAX", "Kubernetes"], years: 5, basis: "listed" });
    expect(understand("What we look for:\nPython\nPreferred Qualifications:\nCUDA\nAbout Example\nWe love Rust")).toMatchObject({ required: ["Python"], preferred: ["CUDA"] });
    expect(understand("You will use Python daily\nAbout Example\nWe love Rust")).toMatchObject({ required: ["Python"], basis: "mentioned" });
    expect(understand("Requirements\nJavaScript, C++ and good reactions").required).toEqual(["C++", "JavaScript"]);
    expect(understand("")).toEqual({ required: [], preferred: [], years: null, basis: "none" });
  });
});

describe("titles", () => {
  it.each([
    ["Sr. Machine Learning Engineer", 1], ["ML Engineer II", 1], ["Research Scientist, AI", 0.6], ["Email Engineer", 0], ["Account Executive, AI", 0],
    ["Backend Engineer, Python", 1], ["AI Software Engineer", 1], ["Analog Design Engineer, AI for Chips", 0.6], ["Founding Engineer (Staff level), AI Product", 0.6], ["AI Strategy Lead and Engineer", 0.6],
  ])("%s", (title, share) => expect(roleMatch(title, ROLES).share).toBe(share));
  it("gives no credit for AI titles to someone who looks for other work", () => expect(roleMatch("AI Engineer", ["Data Analyst"]).share).toBe(0));
  it("reads the level", () => expect(["Sr. Developer", "Staff Engineer", "Engineer"].map(levelOf)).toEqual(["senior", "staff", null]));
  it("knows other spellings of a skill", () => {
    expect(skillKey("K8s")).toBe(skillKey("kubernetes"));
    expect(skillKey("Go")).toBe("go");
    expect(skillKey(" Snowflake Cortex ")).toBe("snowflake cortex");
  });
});

describe("scoreJob", () => {
  it("scores a full match and still shows what only the person can judge", () => {
    const s = scoreJob(job(), me);
    expect([s.judged, s.score]).toEqual([100, 95]);
    expect(s.warnings).toEqual(['Check yourself, work authorization or sponsorship: "We do not offer visa sponsorship"']);
  });
  it("assumes nothing", () => {
    const s = scoreJob(job(), nobody);
    expect([s.score, s.judged]).toEqual([null, 0]);
    expect(scoreJob(job(), { ...nobody, roles: ROLES })).toMatchObject({ score: null, judged: 25 });
    expect(scoreJob(job({ description: "", title: "AI Engineer", work_mode: null }), me).score).toBeNull();
  });
  it("warns about a large gap in years, the arrangement and low pay", () => {
    expect(scoreJob(job(), { ...me, years: 1 }).warnings).toContain("Asks for 5+ years, you have 1");
    expect(scoreJob(job({ work_mode: "onsite" }), me).warnings).toContain("The work arrangement is onsite");
    expect(scoreJob(job({ salary_max: 90000 }), { ...me, min_pay: 100000 }).warnings[0]).toMatch("Pays up to $90,000");
    expect(scoreJob(job({ salary_max: 60, salary_unit: "hourly" }), { ...me, min_pay: 100000 }).warnings).toHaveLength(1);
  });
  it("uses the person's own weights", () => {
    const s = scoreJob(job(), { ...me, weights: { role: 100, skills: 0, experience: 0, projects: 0, seniority: 0, work: 0 } });
    expect(s.score).toBe(100);
  });
  it("finds a quote in a very long line quickly", () => {
    const start = performance.now();
    expect(scoreJob(job({ description: `${"a ".repeat(9900)}security clearance` }), me).warnings).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("a list of jobs", () => {
  const rows = [{ id: "sent", sent_count: 1 }, { id: "low", sent_count: 0 }, { id: "gone", sent_count: 0 }, { id: "high", sent_count: 0 }, { id: "high too", sent_count: 0 }];
  const good = job();
  const postings = [{ id: "sent", ...good }, { id: "low", ...job({ title: "Accountant", skills: ["Excel"], min_years: 20, work_mode: "onsite" }) }, { id: "high", ...good }, { id: "high too", ...good }];
  it("scores what was not sent and could be read", () => {
    const scored = withScores(rows, postings, me);
    expect(scored.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(scored.map((r) => r.score === null)).toEqual([true, false, true, false, false]);
    expect(scored[3]!.score).toBe(scoreJob(good, me).score);
    expect(withScores(rows, postings, null).every((r) => r.score === null)).toBe(true);
  });
  it("puts the best first, those without a match last, and keeps the order of equal ones", () => {
    expect(bestFirst(withScores(rows, postings, me)).map((r) => r.id)).toEqual(["high", "high too", "low", "sent", "gone"]);
  });
});
