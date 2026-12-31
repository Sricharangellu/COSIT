import { parseList, sortColumn, writeList, type ListDef, type ListPage, type ListState } from "@/lib/filters";

// Saved views: filters, sorting and columns under a name. No I/O here. Mirrors public.saved_views.

export type View = { id: string; name: string; query: string };
export type OwnView = View & { is_default: boolean };

export const MAX_VIEW_NAME = 60;
export const MAX_VIEWS = 50;

/** Nobody can change these. The first of each page shows everything, and its id is "all". */
export const READY_VIEWS: Record<ListPage, View[]> = {
  submissions: [
    { id: "all", name: "All submissions", query: "" },
    { id: "active", name: "Active", query: "stage=out:hired,rejected,withdrawn" }, // as "Active submissions" on the dashboard
    { id: "interview", name: "In interview", query: "stage=in:interview" },
    { id: "rtr-pending", name: "RTR pending", query: "stage=in:rtr_pending" },
    { id: "follow-ups", name: "Follow-ups due", query: "follow_up=due&sort=follow_up" },
    { id: "rtr-expiring", name: "RTR expiring soon", query: "stage=out:hired,rejected,withdrawn&rtr_expires=next:30&sort=rtr" },
    { id: "rejected", name: "Rejected", query: "stage=in:rejected" },
  ],
  jobs: [{ id: "all", name: "All jobs", query: "" }, { id: "open", name: "Open jobs", query: "status=in:open" }],
  companies: [{ id: "all", name: "All companies", query: "" }, { id: "vendors", name: "Vendors", query: "kind=in:vendor" }],
  contacts: [{ id: "all", name: "All contacts", query: "" }, { id: "recruiters", name: "Recruiters", query: "who=in:recruiters" }],
};

/**
 * What to save, for the list in VIEW_LISTS. The page number and the name of a view are no part of it, nor an order that only the page has:
 * "Waiting longest" belongs to the date filter of Contacts.
 */
export const viewQuery = (def: ListDef, { q, filters, sort, columns }: ListState): string => writeList(def, { q, filters, sort: sortColumn(def, sort) ? sort : def.defaultSort, columns });

/** A query from the browser, reduced to what this list knows. Refuse to save it when something was left out. */
export function checkViewQuery(def: ListDef, query: string): { query: string; ignored: string[] } {
  const state = parseList(def, new URLSearchParams(query));
  return { query: viewQuery(def, state), ignored: state.ignored };
}

/**
 * What the address opens. A view alone: as it was saved. Anything else in the address: only that, also when a view is named, because then
 * the person changed something. Nothing: the default view, or without one the ready-made view `first`. `view` is the one to name on the page,
 * and `changed` says whether it still fits. `keep`: the list by which the person's own views were saved, when this one sorts in another way.
 */
export function openView(def: ListDef, params: URLSearchParams, own: OwnView[], { first = "all", keep = def }: { first?: string; keep?: ListDef } = {}): { state: ListState; view: View; changed: boolean } {
  const ready = READY_VIEWS[def.page];
  const everything = ready[0]!;
  const address = parseList(def, params);
  const written = [...params.keys()].some((k) => k !== "view" && k !== "page");
  const listOf = (view: View) => (own.some((v) => v.id === view.id) ? keep : def);
  const saved = (view: View) => parseList(listOf(view), new URLSearchParams(view.query));

  const asked = address.view;
  const found = asked ? [...ready, ...own].find((v) => v.id === asked) : undefined;
  const view = found ?? (params.has("view") || written ? undefined : (own.find((v) => v.is_default) ?? ready.find((v) => v.id === first))) ?? everything;
  // A view that is gone is named, not replaced by everything without a word.
  const ignored = asked && !found ? [...address.ignored, "View"] : address.ignored;

  // Always with a view: an address without anything would open the default one again.
  if (written) return { state: { ...address, view: view.id, ignored }, view, changed: viewQuery(listOf(view), address) !== viewQuery(listOf(view), saved(view)) };
  const opened = saved(view);
  return { state: { ...opened, page: address.page, view: view.id, ignored: [...new Set([...ignored, ...opened.ignored])] }, view, changed: false };
}

/** What the menu links "Vendors" and "Recruiters" say after "?". Exactly this is the menu, so that the same tab from a link or a bookmark is not. */
export const MENU_ADDRESS = { companies: "kind=vendor&from=menu", contacts: "who=recruiters&from=menu" } as const;

/** The ready-made view that the menu opens while the person has no default. */
const MENU_VIEW: Partial<Record<ListPage, string>> = { jobs: "open", companies: "vendors", contacts: "recruiters" };

const word = (v: string) => (/^[a-z_]+$/.test(v) ? `in:${v}` : v);
/** How the links were before, such as ?status=open and ?show=all. Null: no condition, but everything on purpose. */
const BEFORE: Partial<Record<ListPage, Record<string, (value: string) => string | null>>> = {
  jobs: { status: (v) => (v === "all" ? null : word(v)), stage: word },
  companies: { kind: word, show: (v) => (v === "all" ? "in:used,archived" : v === "archived" ? "in:archived" : v) },
  contacts: { who: (v) => (v === "recruiters" ? "in:recruiters" : v), show: (v) => (v === "all" ? "in:used,archived" : v === "archived" ? "in:archived" : v) },
};

/**
 * openView() for jobs, companies and contacts, where the menu opens a part of the list: the default view when the person has one, else open
 * jobs, vendors or recruiters. Any other address with a condition opens just that. On the page a ready-made view is named by what the list
 * shows, and only a view of one's own stays in the links. `keep`: see openView().
 */
export function openPage(def: ListDef, params: URLSearchParams, own: OwnView[], keep: ListDef = def): ReturnType<typeof openView> {
  const ready = READY_VIEWS[def.page];
  const conditions = (query: string | URLSearchParams) => parseList(def, new URLSearchParams(query)).filters;
  const menu = params.toString() === (def.page === "jobs" ? "" : MENU_ADDRESS[def.page as keyof typeof MENU_ADDRESS]);

  const given = new URLSearchParams();
  for (const [key, value] of menu ? [] : params) {
    if (key === "from") continue;
    const before = BEFORE[def.page];
    const now = before && Object.hasOwn(before, key) ? before[key]!(value) : value;
    if (now !== null) given.append(key, now);
    else if (!params.has("view")) given.set("view", "all");
  }
  const asked = given.get("view");
  if ([...given.keys()].some((k) => k !== "view" && k !== "page") && (!asked || ready.some((v) => v.id === asked))) {
    const shown = conditions(given);
    const fits = ready.findLast((v) => v.query && conditions(v.query).every((a) => shown.some((b) => a.key === b.key && a.op === b.op && a.value === b.value)));
    given.set("view", (fits ?? ready[0]!).id);
  }
  const opened = openView(def, given, own, { first: menu || def.page === "jobs" ? MENU_VIEW[def.page] : undefined, keep });
  return { ...opened, state: { ...opened.state, view: own.some((v) => v.id === opened.view.id) ? opened.view.id : "all" } };
}
