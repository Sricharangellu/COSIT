import { describe, expect, it } from "vitest";
import { cleared, listHref, parseList, writeList, type ListPage } from "./filters";
import { COMPANY_LIST, CONTACT_LIST, JOB_LIST, JOB_LIST_PLAIN, SUBMISSION_LIST } from "./list-defs";
import { checkViewQuery, openJobs, openRecords, openView, READY_VIEWS, viewQuery, type OwnView } from "./views";

const MINE: OwnView = { id: "aaaaaaaa-0000-4000-8000-000000000001", name: "Good rates", query: "rate=min:65&rate_unit=in:hourly&sort=title&columns=title,rate", is_default: true };
const GONE = "bbbbbbbb-0000-4000-8000-000000000002";
const open = (address: string, own = [MINE]) => openView(SUBMISSION_LIST, new URLSearchParams(address), own);
/** The view named, whether it was changed, and what runs. */
const seen = (address: string, own?: OwnView[]) => {
  const { state, view, changed } = open(address, own);
  return [view.name, changed, viewQuery(SUBMISSION_LIST, state)];
};

describe("ready-made views", () => {
  const defs = { submissions: SUBMISSION_LIST, jobs: JOB_LIST, companies: COMPANY_LIST, contacts: CONTACT_LIST };
  it.each(Object.entries(READY_VIEWS).flatMap(([page, views]) => views.map((v) => [page as ListPage, v.name, v] as const)))("%s: %s can be used as written", (page, _, view) => {
    expect(checkViewQuery(defs[page], view.query)).toEqual({ query: view.query, ignored: [] });
  });
  it("begin with everything", () => {
    for (const views of Object.values(READY_VIEWS)) expect(views[0]).toMatchObject({ id: "all", query: "" });
  });
});

describe("which view opens", () => {
  it("without an address: the default, else everything", () => {
    expect(seen("")).toEqual(["Good rates", false, MINE.query]);
    expect(seen("page=2")).toEqual(["Good rates", false, MINE.query]);
    expect(open("page=2").state.page).toBe(2);
    expect(seen("", [{ ...MINE, is_default: false }])).toEqual(["All submissions", false, ""]);
  });
  it("by its id", () => {
    expect(seen("view=all")).toEqual(["All submissions", false, ""]);
    expect(seen("view=interview")).toEqual(["In interview", false, "stage=in:interview"]);
    expect(seen(`view=${MINE.id}`, [{ ...MINE, is_default: false }])).toEqual(["Good rates", false, MINE.query]);
  });
  it("not when the address says something itself", () => {
    expect(seen("stage=in:offer")).toEqual(["All submissions", true, "stage=in:offer"]);
    expect(seen(`view=${MINE.id}&stage=in:offer`)).toEqual(["Good rates", true, "stage=in:offer"]);
    expect(seen("stage=in:nonsense")).toEqual(["All submissions", false, ""]);
    expect(open("stage=in:nonsense").state.ignored).toEqual(["Status"]);
  });
  it("stays the one opened in the links of the page", () => {
    for (const address of ["", `view=${MINE.id}`, "view=interview", "stage=in:offer", "sort=title"]) {
      const first = open(address);
      expect(open(writeList(SUBMISSION_LIST, first.state))).toEqual(first);
    }
  });
  it("does not come back after everything was cleared", () => {
    for (const address of ["", `view=${MINE.id}`, "stage=in:offer"]) {
      const { state } = open(address);
      const link = writeList(SUBMISSION_LIST, { ...cleared(state), sort: SUBMISSION_LIST.defaultSort, columns: null });
      expect(seen(link)[2]).toBe("");
    }
  });
  it("is named when it is gone", () => {
    for (const address of [`view=${GONE}`, "view=x'", `view=${GONE}&stage=in:offer`]) {
      expect(open(address).view.name).toBe("All submissions");
      expect(open(address).state.ignored).toEqual(["View"]);
      expect(open(address).state.view).toBe("all");
    }
  });
  it("names what no longer works in it", () => {
    expect(open("", [{ ...MINE, query: "salary=min:5&follow_up=overdue" }]).state).toMatchObject({ filters: [{ key: "follow_up" }], ignored: ["salary"] });
  });
});

describe("saving", () => {
  it("keeps search, filters, sorting and columns only", () => {
    expect(viewQuery(SUBMISSION_LIST, parseList(SUBMISSION_LIST, new URLSearchParams(`view=${GONE}&page=4&q=data&stage=in:offer&sort=title&columns=rate`)))).toBe("q=data&stage=in:offer&sort=title&columns=title,rate");
  });
  it("says what it cannot keep", () => {
    expect(checkViewQuery(SUBMISSION_LIST, "stage=in:offer&x=y")).toEqual({ query: "stage=in:offer", ignored: ["x"] });
  });
});

describe("the jobs page", () => {
  const jobs = (address: string) => openJobs(JOB_LIST, new URLSearchParams(address));
  const runs = (address: string) => viewQuery(JOB_LIST, jobs(address));
  it("opens the open jobs, and only what the address says", () => {
    expect(runs("")).toBe("status=in:open");
    expect(runs("page=2")).toBe("status=in:open");
    expect(runs("view=all")).toBe("");
    expect(runs("title=has:data")).toBe("title=has:data");
  });
  it("still knows the links it had before", () => {
    expect(runs("status=all")).toBe("");
    expect(runs("status=closed&stage=approved")).toBe("status=in:closed&stage=in:approved");
    expect(jobs("status=nonsense").ignored).toEqual(["Job status"]);
  });
  it("does not come back to the open ones when that filter is removed", () => {
    const link = listHref("/app/jobs", JOB_LIST, { ...jobs(""), filters: [] });
    expect(link).toBe("/app/jobs?view=all");
    expect(runs(link.split("?")[1]!)).toBe("");
  });
  it("names a view it does not have, and a stage without the job search", () => {
    expect(jobs("view=x-1").ignored).toEqual(["View"]);
    expect(openJobs(JOB_LIST_PLAIN, new URLSearchParams("stage=approved")).ignored).toEqual(["stage"]);
  });
});

describe("openRecords", () => {
  const open = (def: typeof COMPANY_LIST | typeof CONTACT_LIST, query: string) => {
    const state = openRecords(def, new URLSearchParams(query));
    return [writeList(def, { ...state, view: null }), ...state.ignored];
  };
  it("reads the links from before", () => {
    expect(open(COMPANY_LIST, "kind=vendor&q=tech")).toEqual(["q=tech&kind=in:vendor"]);
    expect(open(COMPANY_LIST, "show=all")).toEqual(["show=in:used,archived"]);
    expect(open(CONTACT_LIST, "who=recruiters&show=archived&q=")).toEqual(["who=in:recruiters&show=in:archived"]);
  });
  it("reads its own, and names what it does not know", () => {
    expect(open(COMPANY_LIST, "view=all&kind=in:vendor,client&page=2")).toEqual(["kind=in:vendor,client&page=2"]);
    expect(open(COMPANY_LIST, "kind=nonsense&view=abc")).toEqual(["", "Type", "View"]);
  });
});
