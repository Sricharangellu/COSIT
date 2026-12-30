import { parseList, writeList, type ListDef, type ListPage, type ListState } from "@/lib/filters";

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
  jobs: [{ id: "all", name: "All jobs", query: "" }],
  companies: [{ id: "all", name: "All companies", query: "" }],
  contacts: [{ id: "all", name: "All contacts", query: "" }],
};

/** What to save. The page number and the name of a view are no part of it. */
export const viewQuery = (def: ListDef, { q, filters, sort, columns }: ListState): string => writeList(def, { q, filters, sort, columns });

/** A query from the browser, reduced to what this list knows. Refuse to save it when something was left out. */
export function checkViewQuery(def: ListDef, query: string): { query: string; ignored: string[] } {
  const state = parseList(def, new URLSearchParams(query));
  return { query: viewQuery(def, state), ignored: state.ignored };
}

/**
 * What the address opens. A view alone: as it was saved. Anything else in the address: only that, also when a view is named, because then
 * the person changed something. Nothing: the default view. `view` is the one to name on the page, and `changed` says whether it still fits.
 */
export function openView(def: ListDef, params: URLSearchParams, own: OwnView[]): { state: ListState; view: View; changed: boolean } {
  const ready = READY_VIEWS[def.page];
  const everything = ready[0]!;
  const address = parseList(def, params);
  const written = [...params.keys()].some((k) => k !== "view" && k !== "page");
  const saved = (view: View) => parseList(def, new URLSearchParams(view.query));

  const asked = address.view;
  const found = asked ? [...ready, ...own].find((v) => v.id === asked) : undefined;
  const view = found ?? (params.has("view") || written ? undefined : own.find((v) => v.is_default)) ?? everything;
  // A view that is gone is named, not replaced by everything without a word.
  const ignored = asked && !found ? [...address.ignored, "View"] : address.ignored;

  // Always with a view: an address without anything would open the default one again.
  if (written) return { state: { ...address, view: view.id, ignored }, view, changed: viewQuery(def, address) !== viewQuery(def, saved(view)) };
  const opened = saved(view);
  return { state: { ...opened, page: address.page, view: view.id, ignored: [...new Set([...ignored, ...opened.ignored])] }, view, changed: false };
}

/** Jobs have no saved views on their page. Its menu link opens the open ones; anything in the address, also "?view=all", opens just that. */
export function openJobs(def: ListDef, params: URLSearchParams): ListState {
  const given = new URLSearchParams(params);
  // As the links were before: ?status=open&stage=approved, and "all".
  for (const [key, value] of params) if ((key === "status" || key === "stage") && /^[a-z_]+$/.test(value)) given.set(key, `in:${value}`);
  if (params.get("status") === "all") given.delete("status");
  const written = [...params.keys()].some((k) => k !== "page");
  if (!written) given.set("status", "in:open");
  const state = parseList(def, given);
  return { ...state, view: "all", ignored: state.view && state.view !== "all" ? [...state.ignored, "View"] : state.ignored };
}

const BEFORE: Record<string, (value: string) => string> = {
  kind: (v) => (/^[a-z]+$/.test(v) ? `in:${v}` : v),
  who: (v) => (v === "recruiters" ? "in:recruiters" : v),
  show: (v) => (v === "all" ? "in:used,archived" : v === "archived" ? "in:archived" : v),
};

/** Companies and contacts, which have no saved views on their page. Also reads the links from before and those of the menu: ?kind=vendor, ?who=recruiters, ?show=all. */
export function openRecords(def: ListDef, params: URLSearchParams): ListState {
  const given = new URLSearchParams([...params].map(([key, value]) => [key, Object.hasOwn(BEFORE, key) ? BEFORE[key]!(value) : value]));
  const state = parseList(def, given);
  return { ...state, view: "all", ignored: state.view && state.view !== "all" ? [...state.ignored, "View"] : state.ignored };
}
