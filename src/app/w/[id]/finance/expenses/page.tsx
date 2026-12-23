import type { Metadata } from "next";
import { Badge, Card, CardTitle, Field, Input, PageHeader, Select } from "@/components/ui";
import { formatDay } from "@/lib/crm";
import { EXPENSE_CATEGORIES, formatCents } from "@/lib/finance";
import { financePage, must } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";
import { Pages } from "../../_crm/parts";
import { addExpense } from "../../_finance/actions";
import { CancelForm } from "../../_finance/parts";

export const metadata: Metadata = { title: "Expenses" };

const SIZE = 50;
type Expense = { id: string; spent_on: string; category: string; description: string | null; amount_cents: number; voided_at: string | null; void_reason: string | null };

export default async function ExpensesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const { supabase, ctx, today } = await financePage((await params).id);
  const page = Math.min(Math.max(1, Math.trunc(Number((await searchParams).page)) || 1), 10_000);
  const res = await supabase
    .from("expenses")
    .select("*", { count: "exact" })
    .eq("workspace_id", ctx.ws)
    .order("spent_on", { ascending: false })
    .order("id")
    .range((page - 1) * SIZE, page * SIZE - 1)
    .returns<Expense[]>();
  const expenses = res.error?.code === "PGRST103" ? [] : must(res); // a page after the last one

  return (
    <div className="space-y-6">
      <PageHeader title="Expenses" description="Costs of running the company. Worker pay and vendor fees come from hours, so do not enter them here." />
      {ctx.write ? (
        <Card>
          <CardTitle>Add an expense</CardTitle>
          <CrmForm action={addExpense} workspace={ctx.ws} submit="Add expense" pendingText="Adding…" reset className="space-y-3">
            <input type="hidden" name="$key" value={crypto.randomUUID()} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Day" htmlFor="spent_on">
                <Input id="spent_on" name="spent_on" type="date" defaultValue={today} />
              </Field>
              <Field label="Category" htmlFor="category">
                <Select id="category" name="category">
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Amount" htmlFor="amount">
                <Input id="amount" name="amount" inputMode="decimal" />
              </Field>
              <Field label="Description" htmlFor="description">
                <Input id="description" name="description" maxLength={300} />
              </Field>
            </div>
          </CrmForm>
        </Card>
      ) : null}
      <Card>
        {expenses.length ? (
          <ul className="divide-y divide-slate-100 text-sm">
            {expenses.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium">{e.category}</p>
                  <p className="text-xs break-words text-slate-500">{[formatDay(e.spent_on), e.description, e.void_reason].filter(Boolean).join(" · ")}</p>
                </div>
                <span className={`tabular-nums ${e.voided_at ? "text-slate-400 line-through" : ""}`}>{formatCents(e.amount_cents)}</span>
                {e.voided_at ? <Badge tone="red">Cancelled</Badge> : ctx.write ? <CancelForm ws={ctx.ws} what="expense" id={e.id} name={`${e.category} ${formatCents(e.amount_cents)}`} /> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No expenses yet.</p>
        )}
      </Card>
      <Pages page={page} size={SIZE} total={res.count ?? 0} href={(n) => `/w/${ctx.ws}/finance/expenses?page=${n}`} />
    </div>
  );
}
