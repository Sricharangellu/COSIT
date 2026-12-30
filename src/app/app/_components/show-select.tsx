import { Select } from "@/components/ui";

/** Which records a list shows, from "show" in the address. What was archived is left out until someone asks for it. */
export type Show = "in-use" | "archived" | "all";
export const readShow = (value: string | undefined): Show => (value === "archived" || value === "all" ? value : "in-use");

/** Part of the search form of a list, so its button applies it. */
export function ShowSelect({ value }: { value: Show }) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-600">
      Show
      <Select key={value} name="show" defaultValue={value === "in-use" ? "" : value} className="w-auto py-1.5">
        <option value="">In use</option>
        <option value="archived">Archived</option>
        <option value="all">All</option>
      </Select>
    </label>
  );
}

/** The address of a list without what is usual. */
export function listHref(path: string, params: Record<string, string | null | undefined>): string {
  const query = new URLSearchParams(Object.entries(params).filter((p): p is [string, string] => Boolean(p[1]) && p[1] !== "in-use")).toString();
  return query ? `${path}?${query}` : path;
}
