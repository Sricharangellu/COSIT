import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Company, Contact } from "@/lib/types";
import { all } from "./search-data";

export type CompanyChoice = Pick<Company, "id" | "name" | "kind" | "relationship" | "archived_at">;
export type ContactChoice = Pick<Contact, "id" | "full_name" | "company_id" | "archived_at">;

/** What the form of a submission offers. Archived ones are included: a choice that was saved must stay. */
export async function loadChoices(supabase: SupabaseClient): Promise<{ companies: CompanyChoice[]; contacts: ContactChoice[] }> {
  const [companies, contacts] = await Promise.all([
    all<CompanyChoice>((from, to) => supabase.from("companies").select("id, name, kind, relationship, archived_at").order("name").order("id").range(from, to)),
    all<ContactChoice>((from, to) => supabase.from("contacts").select("id, full_name, company_id, archived_at").order("full_name").order("id").range(from, to)),
  ]);
  return { companies, contacts };
}
