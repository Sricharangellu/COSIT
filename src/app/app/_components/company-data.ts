import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Company } from "@/lib/types";
import { all } from "./search-data";

/** Every company for a list of choices, also beyond 1,000. CompanyOptions leaves out the archived ones. */
export const loadCompanyChoices = (supabase: SupabaseClient) =>
  all<Pick<Company, "id" | "name" | "kind" | "archived_at">>((from, to) => supabase.from("companies").select("id, name, kind, archived_at").order("name").order("id").range(from, to));
