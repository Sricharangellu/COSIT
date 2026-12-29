import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_PERIOD, parsePeriod, periodKey } from "@/lib/activity-period";
import { logError } from "@/lib/log";

// The date filter that each page remembers for a person. Only a convenience: when it cannot be read, the page opens with its own default.

/** For each page the dates it can filter by. The first one is the default. Mirrors the check on page_filters. */
export const PAGE_FILTERS = {
  gmail_suggestions: { period: periodKey(DEFAULT_PERIOD), fields: ["last_email"] },
  // All time: otherwise most contacts would seem to be missing.
  contacts: { period: "all", fields: ["created", "last_contacted", "not_contacted"] },
} as const;
export type FilterPage = keyof typeof PAGE_FILTERS;
export type PageFilter = { period: string; field: string };

export const defaultFilter = (page: FilterPage): PageFilter => ({ period: PAGE_FILTERS[page].period, field: PAGE_FILTERS[page].fields[0] });

const valid = (page: FilterPage, f: PageFilter) => parsePeriod(f.period) !== null && (PAGE_FILTERS[page].fields as readonly string[]).includes(f.field);

export async function loadPageFilter(supabase: SupabaseClient, page: FilterPage): Promise<PageFilter> {
  const { data, error } = await supabase.from("page_filters").select("period, field:date_field").eq("page", page).maybeSingle<PageFilter>();
  if (error) logError("personal records", error);
  return data && valid(page, data) ? data : defaultFilter(page);
}

/** Returns whether it was saved. */
export async function storePageFilter(supabase: SupabaseClient, page: FilterPage, f: PageFilter): Promise<boolean> {
  if (!valid(page, f)) return false;
  const { error } = await supabase.from("page_filters").upsert({ page, period: f.period, date_field: f.field, updated_at: new Date().toISOString() }, { onConflict: "user_id,page" });
  if (error) logError("personal records", error);
  return !error;
}
