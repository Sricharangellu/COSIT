"use server";

import { requireUser } from "@/lib/auth";
import type { SearchAnswer } from "@/lib/search";
import { searchAll } from "./search-all";

/** For the panel below the search field. An action, so that what someone types is not in an address. */
export async function quickSearch(typed: unknown): Promise<SearchAnswer> {
  const { supabase } = await requireUser();
  return searchAll(supabase, typed, 5);
}
