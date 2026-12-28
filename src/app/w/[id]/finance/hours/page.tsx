import Link from "next/link";
import type { Metadata } from "next";
import { Badge, Card, CardTitle, Field, Input, PageHeader } from "@/components/ui";
import { formatDay } from "@/lib/crm";
import { addDays, formatCents, type Terms, type WorkEntry } from "@/lib/finance";
import { PLACEMENT_STATUS_LABEL } from "@/lib/recruiting";
import { financePage, must } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";
import { createInvoice } from "../../_finance/actions";
import { EntryList, entryAmount, entryPeriod } from "../../_finance/parts";

export const metadata: Metadata = { title: "Hours and rates" };

export default async function HoursPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, ctx, placements, today, label } = await financePage((await params).id);
  const base = `/w/${ctx.ws}/finance`;
  const [waitingRes, readyRes, termsRes] = await Promise.all([
    supabase.from("work_entries").select("*").eq("workspace_id", ctx.ws).eq("status", "entered").order("period_end").limit(500).returns<WorkEntry[]>(),
    supabase.from("work_entries").select("*").eq("workspace_id", ctx.ws).eq("status", "approved").is("invoice_id", null).order("period_end").limit(500).returns<WorkEntry[]>(),
    supabase.from("placement_terms").select("*").eq("workspace_id", ctx.ws).lte("effective_from", today).order("effective_from", { ascending: false }).limit(1000).returns<Terms[]>(),
  ]);
  const ready = must(readyRes);
  const terms = must(termsRes);
  const payer = (e: WorkEntry) => placements.find((p) => p.id === e.placement_id);
  const companies = [...new Map(ready.map((e) => [payer(e)?.bill_to ?? "", payer(e)?.bill_to_name ?? null]))];

  return (
    <div className="space-y-6">
      <PageHeader title="Hours and rates" description="Open a placement to set its rates and add hours." />
      <Card>
        <CardTitle>Waiting for approval</CardTitle>
        <EntryList ctx={ctx} entries={must(waitingRes)} label={label} empty="Nothing is waiting." />
      </Card>
      <Card>
        <CardTitle>Ready to invoice</CardTitle>
        {companies.length ? (
          <div className="space-y-6">
            {companies.map(([company, name]) => {
              const entries = ready.filter((e) => (payer(e)?.bill_to ?? "") === company);
              const list = (
                <ul className="space-y-1">
                  {entries.map((e) => (
                    <li key={e.id}>
                      <label className="flex flex-wrap items-center gap-x-2 text-sm">
                        {company && ctx.write ? <input type="checkbox" name="$entry" value={e.id} defaultChecked /> : null}
                        <span className="min-w-0 flex-1 basis-56">
                          {label(e.placement_id)} <span className="text-slate-500">· {entryPeriod(e)} · {entryAmount(e)}</span>
                        </span>
                        <span className="tabular-nums">{formatCents(e.bill_cents ?? 0)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              );
              return (
                <section key={company} aria-label={name ?? "No company to bill"} className="space-y-3">
                  <h3 className="text-sm font-semibold">{name ?? "No company to bill"}</h3>
                  {company && ctx.write ? (
                    <CrmForm action={createInvoice} workspace={ctx.ws} submit="Create invoice" pendingText="Creating…" label={`Create invoice for ${name}`} className="space-y-3">
                      {list}
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Invoice date" htmlFor={`issued-${company}`}>
                          <Input id={`issued-${company}`} name="issued_on" type="date" defaultValue={today} />
                        </Field>
                        <Field label="Due date" htmlFor={`due-${company}`} hint="Filled in as 30 days.">
                          <Input id={`due-${company}`} name="due_on" type="date" defaultValue={addDays(today, 30)} />
                        </Field>
                      </div>
                    </CrmForm>
                  ) : (
                    <>
                      {list}
                      {company ? null : <p className="text-sm text-amber-800">Ask a recruiter to add the client to the job, so there is a company to bill.</p>}
                    </>
                  )}
                </section>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-slate-500">Approved hours and fees appear here.</p>
        )}
      </Card>
      <Card>
        <CardTitle>Placements</CardTitle>
        {placements.length ? (
          <ul className="divide-y divide-slate-100">
            {placements
              .filter((p) => p.status !== "cancelled")
              .map((p) => {
                const now = terms.find((t) => t.placement_id === p.id);
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                    <div className="min-w-0 flex-1 basis-56">
                      <Link href={`${base}/placements/${p.id}`} className="font-medium hover:text-indigo-700">
                        {p.person}, {p.job}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {[p.bill_to_name ? `Bill to ${p.bill_to_name}` : null, `from ${formatDay(p.start_date)}`, PLACEMENT_STATUS_LABEL[p.status]].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    {p.arrangement === "direct_hire" ? (
                      <Badge>One-time fee</Badge>
                    ) : now ? (
                      <span className="text-slate-600">
                        {formatCents(now.bill_cents)} bill, {formatCents(now.pay_cents)} pay
                      </span>
                    ) : (
                      <Badge tone="amber">No current rates</Badge>
                    )}
                  </li>
                );
              })}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Placements that recruiters create appear here.</p>
        )}
      </Card>
    </div>
  );
}
