import { describe, expect, it } from "vitest";
import { cleared, listHref, parseList, writeList, type ListDef, type ListPage } from "./filters";
import { COMPANY_LIST, CONTACT_LIST, JOB_LIST, JOB_LIST_PLAIN, LISTS, SUBMISSION_LIST, VIEW_LISTS } from "./list-defs";
import { checkViewQuery, MENU_ADDRESS, openPage, openView, READY_VIEWS, viewQuery, type OwnView } from "./views";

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
  const jobs = (address: string) => openPage(JOB_LIST, new URLSearchParams(address), []).state;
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
    expect(openPage(JOB_LIST_PLAIN, new URLSearchParams("stage=approved"), []).state.ignored).toEqual(["stage"]);
  });
});

describe("the pages of companies and contacts", () => {
  const open = (def: typeof COMPANY_LIST | typeof CONTACT_LIST, query: string) => {
    const { state } = openPage(def, new URLSearchParams(query), []);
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

describe("saved views on jobs, companies and contacts", () => {
  const own = (query: string, is_default = true): OwnView => ({ id: MINE.id, name: "Mine", query, is_default });
  const seen = (def: ListDef, address: string, views: OwnView[] = []) => {
    const { state, view, changed } = openPage(def, new URLSearchParams(address), views);
    return [view.name, changed, viewQuery(def, state), ...state.ignored];
  };
  const JOBS = own("status=in:closed&sort=title");
  const CLIENTS = own("kind=in:client");
  const GMAIL = own("email=has:gmail");

  it("the menu opens the default view, else its own list", () => {
    expect(seen(JOB_LIST, "")).toEqual(["Open jobs", false, "status=in:open"]);
    expect(seen(JOB_LIST, "", [JOBS])).toEqual(["Mine", false, JOBS.query]);
    expect(seen(COMPANY_LIST, MENU_ADDRESS.companies)).toEqual(["Vendors", false, "kind=in:vendor"]);
    expect(seen(COMPANY_LIST, MENU_ADDRESS.companies, [CLIENTS])).toEqual(["Mine", false, CLIENTS.query]);
    expect(seen(CONTACT_LIST, MENU_ADDRESS.contacts)).toEqual(["Recruiters", false, "who=in:recruiters"]);
    expect(seen(CONTACT_LIST, MENU_ADDRESS.contacts, [GMAIL])).toEqual(["Mine", false, GMAIL.query]);
    expect(seen(COMPANY_LIST, MENU_ADDRESS.companies, [{ ...CLIENTS, is_default: false }])[0]).toBe("Vendors");
  });
  it("an address without conditions opens the default view too, else everything", () => {
    expect(seen(COMPANY_LIST, "")).toEqual(["All companies", false, ""]);
    expect(seen(COMPANY_LIST, "", [CLIENTS])[0]).toBe("Mine");
  });
  it("a condition, a link from before or a chosen view always wins over the default", () => {
    expect(seen(JOB_LIST, "status=all", [JOBS])).toEqual(["All jobs", false, ""]);
    expect(seen(JOB_LIST, "view=all", [JOBS])).toEqual(["All jobs", false, ""]);
    expect(seen(JOB_LIST, "stage=approved", [JOBS])).toEqual(["All jobs", true, "stage=in:approved"]);
    expect(seen(COMPANY_LIST, "kind=vendor", [CLIENTS])).toEqual(["Vendors", false, "kind=in:vendor"]);
    expect(seen(COMPANY_LIST, `${MENU_ADDRESS.companies}&q=tech`, [CLIENTS])).toEqual(["Vendors", true, "q=tech&kind=in:vendor"]);
    expect(seen(CONTACT_LIST, "who=recruiters", [GMAIL])).toEqual(["Recruiters", false, "who=in:recruiters"]);
    expect(seen(CONTACT_LIST, "q=rita", [GMAIL])).toEqual(["All contacts", true, "q=rita"]);
    expect(seen(CONTACT_LIST, "view=recruiters", [GMAIL])).toEqual(["Recruiters", false, "who=in:recruiters"]);
  });
  it("names the ready-made view that the address shows, and what was changed in it", () => {
    expect(seen(JOB_LIST, "view=all&status=in:open")).toEqual(["Open jobs", false, "status=in:open"]);
    expect(seen(JOB_LIST, "view=all&status=in:open&sort=title")).toEqual(["Open jobs", true, "status=in:open&sort=title"]);
    expect(seen(COMPANY_LIST, "view=all&kind=in:client")).toEqual(["All companies", true, "kind=in:client"]);
  });
  it("stays the one opened in the links of the page, also when everything was taken out", () => {
    for (const [def, address, views] of [[JOB_LIST, "", [JOBS]], [COMPANY_LIST, MENU_ADDRESS.companies, [CLIENTS]], [CONTACT_LIST, MENU_ADDRESS.contacts, []], [JOB_LIST, "", []]] as [ListDef, string, OwnView[]][]) {
      const first = openPage(def, new URLSearchParams(address), views);
      const again = (state: typeof first.state) => openPage(def, new URLSearchParams(listHref("/x", def, state).split("?")[1]), views);
      expect(again(first.state)).toEqual(first);
      expect(again({ ...first.state, filters: [] }).state.filters).toEqual([]);
    }
  });
  it("says when a view is gone", () => expect(seen(COMPANY_LIST, `view=${GONE}`, [CLIENTS])).toEqual(["All companies", false, "", "View"]));

  // The date filter of Contacts brings an order of its own.
  const withDates = (address: string, views: OwnView[] = [], def = LISTS.contacts_added) => openPage(def, new URLSearchParams(address), views, CONTACT_LIST);
  it("a view of one's own keeps its order while the date filter is on, and a ready-made one follows the dates", () => {
    expect(withDates("", [GMAIL]).state.sort).toBe("name");
    expect(withDates(MENU_ADDRESS.contacts).state.sort).toBe("-added");
    const { state } = withDates("", [GMAIL]);
    expect(withDates(listHref("/x", LISTS.contacts_added, state).split("?")[1]!, [GMAIL])).toMatchObject({ changed: false, state: { sort: "name" } });
    expect(withDates(`view=${MINE.id}&email=has:gmail&sort=-added`, [GMAIL]).changed).toBe(true);
  });
  it("saves the order that the dates brought, except the one that needs them", () => {
    expect(viewQuery(VIEW_LISTS.contacts, withDates("who=recruiters").state)).toBe("who=in:recruiters&sort=-added");
    const waiting = viewQuery(VIEW_LISTS.contacts, withDates("who=recruiters", [], LISTS.contacts_waiting).state);
    expect(checkViewQuery(VIEW_LISTS.contacts, waiting)).toEqual({ query: "who=in:recruiters", ignored: [] });
  });
  it("saves newest first as such, so that it stays when jobs get a match", () => {
    expect(viewQuery(VIEW_LISTS.jobs, openPage(JOB_LIST_PLAIN, new URLSearchParams("status=open"), []).state)).toBe("status=in:open&sort=-added");
  });
});
