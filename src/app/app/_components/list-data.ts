import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { applyFilters, applySort, type QueryContext } from "@/lib/filter-query";
import { choiceKey } from "@/lib/filter-form";
import { idsIn, readChoices, type Filter, type ListDef, type ListPage, type ListState } from "@/lib/filters";
import { must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import type { Stage } from "@/lib/stages";
import { openPage, openView, type OwnView, type View } from "@/lib/views";
import { withOnly } from "./list-parts";
import { all } from "./search-data";

// How the pages with filters read: the table, the board, the jobs, vendors and contacts, and their files. Everything is filtered, sorted,
// counted and paged in the database, with the access rules of the person.

export const PAGE_SIZE = 50;

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
/** The address as the filters read it. */
export function toParams(given: Awaited<SearchParams>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(given)) for (const v of [value ?? []].flat()) params.append(key, v);
  return params;
}

export async function loadViews(supabase: SupabaseClient, page: ListPage): Promise<OwnView[]> {
  return must<OwnView[]>(await supabase.from("saved_views").select("id, name, query, is_default").eq("page", page).order("name").order("id"));
}

/** What the address opens: a view, the default one, or the conditions in it. `keep`: see openView(). */
export async function openList(supabase: SupabaseClient, def: ListDef, params: URLSearchParams, keep?: ListDef): Promise<{ state: ListState; view: View; changed: boolean; own: OwnView[] }> {
  const own = await loadViews(supabase, def.page);
  return { ...(def.page === "submissions" ? openView(def, params, own) : openPage(def, params, own, keep)), own };
}

type Conditions = Pick<ListState, "filters" | "q">;
type Order = Conditions & Pick<ListState, "sort">;

const context = async (): Promise<QueryContext> => ({ now: new Date(), timeZone: await getTimeZone() });
// Not async: whoever awaited it would run it, instead of adding the order and the page.
const query = (supabase: SupabaseClient, def: ListDef, state: Conditions, select: string, ctx: QueryContext, options: { count: "exact"; head?: boolean } = { count: "exact" }) =>
  applyFilters(supabase.from(def.source).select(select, options), def, state, ctx);

/** How many records fit. For all of them, also archived ones, leave out `state`. */
export async function countList(supabase: SupabaseClient, def: ListDef, state?: Conditions): Promise<number> {
  const narrow = state && (state.q || state.filters.length || def.always || def.fields.some((f) => f.absent));
  const result = narrow ? await query(supabase, def, state, "id", await context(), { count: "exact", head: true }) : await supabase.from(def.page).select("id", { count: "exact", head: true });
  must({ ...result, data: true });
  return result.count ?? 0;
}

/**
 * For a list that is empty without a search or a filter: the archived records that it leaves out, and the filters that show them. null: there
 * are none. `tab`: the filters of the tab. `inUse`: whether other tabs have records in use; if not, archived ones of any kind count.
 */
export async function loadArchived(supabase: SupabaseClient, def: ListDef, tab: Filter[], inUse: boolean): Promise<{ total: number; filters: Filter[] } | null> {
  for (const from of inUse ? [tab] : [tab, []]) {
    const filters = withOnly(from, "show", "archived");
    const total = await countList(supabase, def, { q: "", filters });
    if (total) return { total, filters };
  }
  return null;
}

/**
 * One page, with the number of all matches. `page` is the one shown: past the end that is the last one. `select` names columns of the
 * view, and `size` the rows of a page (at most 1,000).
 */
export async function loadList<T>(supabase: SupabaseClient, def: ListDef, state: Order & Pick<ListState, "page">, select: string, size = PAGE_SIZE): Promise<{ rows: T[]; total: number; page: number }> {
  const ctx = await context();
  const read = (page: number) => applySort(query(supabase, def, state, select, ctx), def, state).range((page - 1) * size, page * size - 1);
  const result = await read(state.page);
  const past = result.error?.code === "PGRST103"; // the database refuses a page after the last one
  const rows = past ? [] : must<T[]>(result);
  if (rows.length || state.page === 1) return { rows, total: result.count ?? 0, page: state.page };
  const total = await countList(supabase, def, state);
  const page = Math.max(1, Math.ceil(total / size));
  const last = await read(page);
  return { rows: must<T[]>(last), total: last.count ?? 0, page };
}

/** The first rows of each column of the board, and how many it has. The filters are those of the table, so both show the same number. */
export async function loadColumns<T>(supabase: SupabaseClient, def: ListDef, state: Order, stages: readonly Stage[], select: string, size: number): Promise<{ stage: Stage; rows: T[]; total: number }[]> {
  const ctx = await context();
  return Promise.all(
    stages.map(async (stage) => {
      const result = await applySort(query(supabase, def, state, select, ctx).eq("pipeline_stage", stage), def, state).range(0, size - 1);
      return { stage, rows: must<T[]>(result), total: result.count ?? 0 };
    }),
  );
}

/**
 * Every match, in order. `select` needs the id. When records change while it reads, one could be missing or there twice, so it checks,
 * tries once more, and then fails: a file must never look complete when it is not.
 */
export async function loadAll<T extends { id: string }>(supabase: SupabaseClient, def: ListDef, state: Order, select: string, ids?: string[]): Promise<T[]> {
  const ctx = await context();
  for (let attempt = 1; ; attempt++) {
    let total: number | null = null;
    const rows = await all<T>(async (from, to) => {
      const picked = query(supabase, def, state, select, ctx);
      const result = await applySort(ids ? picked.in("id", ids) : picked, def, state).range(from, to);
      // Exactly a full last page: the one after it does not exist.
      if (from > 0 && result.error?.code === "PGRST103") return { data: [], error: null };
      total ??= result.count;
      return result;
    });
    if (rows.length === total && new Set(rows.map((r) => r.id)).size === total) return rows;
    if (attempt === 2) throw new Error("The records changed while they were read");
  }
}

export type Choice = { value: string; label: string };
type Named = { id: string; name: string; archived_at: string | null };

/** Records to choose from. Submissions only ever have vendors, and people who handled one. */
async function records(supabase: SupabaseClient, def: ListDef, from: "companies" | "contacts", asked: string[]): Promise<Choice[]> {
  const [source, columns] = from === "companies" ? ["company_list", "id, name, archived_at"] : ["contact_list", "id, name:full_name, archived_at"];
  const read = (narrow: string | null) =>
    all<Named>((a, b) => {
      const list = supabase.from(source!).select(columns!);
      return (narrow ? list.or(narrow) : list).order(from === "companies" ? "name" : "full_name").order("id").range(a, b);
    });
  const narrow = def.page !== "submissions" ? null : from === "companies" ? "kind.eq.vendor,submission_count.gt.0" : "submission_count.gt.0";
  // One that is asked for stays in the list, whatever it is now.
  const rows = await read(narrow && asked.length ? `${narrow},id.in.(${asked.join(",")})` : narrow);
  return rows.map((r) => ({ value: r.id, label: r.archived_at ? `${r.name} (archived)` : r.name }));
}

/**
 * What the panel offers for lists that are not fixed, by field, and the name of each record for the chips. Values that are in the address
 * and no longer exist are there too, so that they can be taken out.
 */
export async function loadChoices(supabase: SupabaseClient, def: ListDef, state: ListState): Promise<{ choices: Record<string, Choice[]>; names: Map<string, string> }> {
  const asked = idsIn(def, state);
  const names = new Map<string, string>();
  const lists = await Promise.all(
    def.fields.filter((f) => f.type === "choice" && !f.options).map(async (f): Promise<[string, Choice[]]> => {
      const chosen = state.filters.filter((x) => x.key === f.key).flatMap((x) => readChoices(x.value)).filter((v) => v !== null);
      let found: Choice[];
      if (f.from) {
        found = await records(supabase, def, f.from, asked[f.from]);
        for (const c of found) names.set(c.value, c.label);
      } else {
        // Words typed before. Submissions show them from their job.
        const rows = await all<Record<string, string>>((a, b) => supabase.from("jobs").select(f.column).not(f.column, "is", null).order(f.column).order("id").range(a, b));
        found = [...new Set(rows.map((r) => r[f.column]!))].map((word) => ({ value: word, label: word }));
      }
      const missing = [...new Set(chosen)].filter((v) => !found.some((c) => c.value === v)).map((v) => ({ value: v, label: f.from ? "A record that no longer exists" : v }));
      return [f.key, [...(f.none ? [{ value: "none", label: f.none }] : []), ...[...found, ...missing].map((c) => ({ ...c, value: choiceKey(c.value) }))]];
    }),
  );
  return { choices: Object.fromEntries(lists), names };
}
