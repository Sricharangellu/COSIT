import { EmptyState } from "@/components/ui";
import { JumpSelect, ListLink } from "./list-nav";
import { listHref, type Filter, type ListDef, type ListState } from "@/lib/filters";

// What the lists of companies and contacts share.

/** The filters with only this choice of a field, or without the field. The others stay. */
export const withOnly = (filters: Filter[], key: string, value: string | null): Filter[] => [...filters.filter((f) => f.key !== key), ...(value ? [{ key, op: "in" as const, value }] : [])];

/** Which records: in use, archived or all. The address says nothing while it is the usual one. */
export function ShowSelect({ path, def, state }: { path: string; def: ListDef; state: ListState }) {
  const value = state.filters.find((f) => f.key === "show")?.value ?? "used";
  const options = [{ value: "used", label: "In use" }, { value: "archived", label: "Archived" }, { value: "used,archived", label: "All" }];
  const href = (show: string) => listHref(path, def, { ...state, filters: withOnly(state.filters, "show", show === "used" ? null : show), page: 1 });
  return <JumpSelect id="show" label="Show" options={options} value={value} hrefs={Object.fromEntries(options.map((o) => [o.value, href(o.value)]))} />;
}

/** What an empty list says when its records are archived. The link shows them. */
export function AllArchived({ total, href }: { total: number; href: string }) {
  return (
    <EmptyState title="All are archived">
      <ListLink href={href} className="text-indigo-700 underline">Show {total === 1 ? "the archived one" : `the ${total.toLocaleString("en-US")} archived`}</ListLink>
    </EmptyState>
  );
}

export function LeftOut({ children }: { children: string | null }) {
  return children ? <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset">{children}</p> : null;
}

export const tabClass = (current: boolean) => `rounded-md px-3 py-1.5 text-sm ${current ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200"}`;
