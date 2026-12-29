import Link from "next/link";
import type { Metadata } from "next";
import { Badge, Card, CardTitle, Field, Input, PageHeader, Select } from "@/components/ui";
import { formatDay } from "@/lib/crm";
import { ARRANGEMENT_LABEL, PLACEMENT_STATUS_LABEL, type Placement } from "@/lib/recruiting";
import { must, recruitingPage } from "../_crm/context";
import { CrmForm } from "../_crm/form";
import { closePlacement } from "../_recruiting/actions";

export const metadata: Metadata = { title: "Placements" };

type Row = Placement & {
  submission: { id: string; job: { title: string; client: { name: string } | null } };
  candidate: { id: string; approved_at: string | null; missing_checks: string[]; contact: { full_name: string } };
};
const COLUMNS =
  "*, submission:submissions!inner(id, job:jobs!inner(title, client:companies(name))), candidate:candidates!inner(id, approved_at, missing_checks, contact:contacts!inner(full_name))";

export default async function PlacementsPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, ctx, can } = await recruitingPage((await params).id);
  const rows = () => supabase.from("placements").select(COLUMNS).eq("workspace_id", ctx.ws);
  const [active, closed] = await Promise.all([
    rows().eq("status", "active").order("start_date", { ascending: false }).limit(300).returns<Row[]>(),
    rows().neq("status", "active").order("updated_at", { ascending: false }).limit(50).returns<Row[]>(),
  ]);
  const summary = (p: Row) => (
    <div className="min-w-0 flex-1 basis-56">
      <Link href={`/w/${ctx.ws}/submissions/${p.submission.id}`} className="font-medium hover:text-indigo-700">
        {p.candidate.contact.full_name}, {p.submission.job.title}
      </Link>
      <p className="text-xs text-slate-500">
        {[p.submission.job.client?.name, ARRANGEMENT_LABEL[p.arrangement], `${formatDay(p.start_date)} to ${p.end_date ? formatDay(p.end_date) : "open"}`, p.end_reason].filter(Boolean).join(" · ")}
      </p>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Placements" description="Create a placement from an accepted submission." />
      <Card>
        <CardTitle>Active</CardTitle>
        {must(active).length ? (
          <ul className="divide-y divide-slate-100">
            {must(active).map((p) => (
              <li key={p.id} className="space-y-2 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {summary(p)}
                  {p.candidate.missing_checks.length ? (
                    <Link href={`/w/${ctx.ws}/candidates/${p.candidate.id}`}>
                      <Badge tone="red">Renew: {p.candidate.missing_checks.join(", ")}</Badge>
                    </Link>
                  ) : null}
                  {can("finance.read") ? (
                    <Link href={`/w/${ctx.ws}/finance/placements/${p.id}`} className="text-indigo-700">
                      Rates and hours<span className="sr-only"> of {p.candidate.contact.full_name}</span>
                    </Link>
                  ) : null}
                </div>
                {ctx.write ? (
                  <details>
                    <summary className="cursor-pointer text-indigo-700">
                      End or cancel<span className="sr-only"> the placement of {p.candidate.contact.full_name}</span>
                    </summary>
                    <CrmForm action={closePlacement} workspace={ctx.ws} submit="Close placement" pendingText="Closing…" variant="danger" className="mt-3 space-y-3" confirmText="Close this placement? It cannot be opened again.">
                      <input type="hidden" name="$id" value={p.id} />
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="What happened" htmlFor={`status-${p.id}`}>
                          <Select id={`status-${p.id}`} name="status" defaultValue="ended">
                            <option value="ended">It ended</option>
                            <option value="cancelled">It never started</option>
                          </Select>
                        </Field>
                        <Field label="Last day" htmlFor={`end-${p.id}`}>
                          <Input id={`end-${p.id}`} name="end_date" type="date" defaultValue={p.end_date ?? ""} />
                        </Field>
                        <Field label="Reason" htmlFor={`reason-${p.id}`}>
                          <Input id={`reason-${p.id}`} name="reason" maxLength={500} />
                        </Field>
                      </div>
                    </CrmForm>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No active placements.</p>
        )}
      </Card>
      {must(closed).length ? (
        <Card>
          <CardTitle>Closed</CardTitle>
          <ul className="divide-y divide-slate-100">
            {must(closed).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                {summary(p)}
                <Badge>{PLACEMENT_STATUS_LABEL[p.status]}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
