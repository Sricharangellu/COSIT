import "server-only";
import type { requireUser } from "@/lib/auth";
import { COMPANY_KIND_LABEL, type CompanyKind } from "@/lib/domain";
import { logError } from "@/lib/log";
import type { CompanyListRow } from "@/lib/types";
import type { FormState } from "@/lib/validation";
import { count } from "@/lib/vendors";

// Never add "use server" here, see action-helpers.ts.

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];
export type Described = { name: string; kind: CompanyKind; website: string | null };
type Similar = NonNullable<FormState["similar"]>;
type Row = { id: string; name: string; kind: CompanyKind; archived: boolean; reason: string };

/** The companies that look like this one, and the one that is exactly the same, which the database refuses. */
export async function lookAlikes(supabase: Supabase, company: Described, except?: string): Promise<{ refused: FormState } | { refused?: undefined; similar: Similar; exact: Similar; rows: Row[] }> {
  const fail = (error: { message: string }) => ({
    refused: { error: `We couldn't check for a similar company. Nothing was saved. Try again. Reference: ${logError("personal records", error)}` },
  });
  const found = await supabase.rpc("similar_companies", { p_name: company.name, p_website: company.website, p_except: except ?? null });
  if (found.error) return fail(found.error);
  const rows = found.data as Row[];
  if (!rows.length) return { similar: [], exact: [], rows };
  const more = await supabase.from("company_list").select("id, location, submission_count").in("id", rows.map((r) => r.id));
  if (more.error) return fail(more.error);
  const about = new Map((more.data as Pick<CompanyListRow, "id" | "location" | "submission_count">[]).map((r) => [r.id, r]));
  const same = (r: Row) => r.kind === company.kind && r.name.toLowerCase() === company.name.toLowerCase();
  const record = (r: Row): Similar[number] => ({
    href: `/app/companies/${r.id}`,
    label: r.name,
    reasons: [r.reason.toLowerCase()],
    lines: [r.kind === company.kind ? null : COMPANY_KIND_LABEL[r.kind], about.get(r.id)?.location, count(about.get(r.id)?.submission_count ?? 0, "submission")].filter((l) => l != null),
    strong: same(r),
    ...(r.archived ? { archivedId: r.id } : {}),
  });
  return { similar: rows.map(record), exact: rows.filter(same).map(record), rows };
}
