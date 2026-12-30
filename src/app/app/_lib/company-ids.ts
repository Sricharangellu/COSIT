import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CompanyKind, EmploymentType } from "@/lib/domain";
import { ReadError } from "@/lib/query";
import { all } from "../_components/search-data";
import { dbFailure } from "./action-helpers";

/** The same company in other words: "Example Labs, Inc." and "example labs". As company_key() in the database. */
const companyKey = (name: string) => name.toLowerCase().trim().replace(/[,. ]+(inc|llc|ltd|corp|corporation|co)\.?$/, "").replace(/[^\p{L}\p{N}]+/gu, "");

/** Finds companies by name and adds the missing ones. Returns how to look up an id, or what to tell the person. */
export async function companyIds(supabase: SupabaseClient, userId: string, wanted: { name: string; type: EmploymentType | null }[]) {
  let known: { id: string; name: string; kind: CompanyKind }[];
  try {
    known = await all((from, to) => supabase.from("companies").select("id, name, kind").neq("kind", "vendor").order("created_at").order("id").range(from, to));
  } catch (e) {
    if (e instanceof ReadError) return { error: dbFailure(e) };
    throw e;
  }
  const ids = new Map<string, string>();
  for (const c of known) if (!ids.has(companyKey(c.name))) ids.set(companyKey(c.name), c.id);
  const missing = new Map<string, { user_id: string; name: string; kind: CompanyKind }>();
  for (const { name, type } of wanted) {
    const key = companyKey(name);
    if (!ids.has(key) && !missing.has(key)) missing.set(key, { user_id: userId, name, kind: type?.startsWith("contract") ? "client" : "employer" });
  }
  if (missing.size) {
    const { data, error } = await supabase.from("companies").insert([...missing.values()]).select("id, name");
    if (error) return { error: dbFailure(error) };
    for (const c of data) ids.set(companyKey(c.name), c.id);
  }
  return { idOf: (name: string) => ids.get(companyKey(name)) ?? null };
}
