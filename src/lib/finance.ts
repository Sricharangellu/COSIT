import { z } from "zod";
import { id, idRequired, text } from "@/lib/crm";

// Money of an organization. No I/O here. Amounts are whole cents and percentages are hundredths of a percent, so nothing
// is ever a decimal number in JavaScript. The calculations are in the database (supabase/migrations/20261226000000_finance.sql).

/** "$1,072.50" to 107250. Works on the digits, never on a decimal number. Null when it is not a plain amount. */
export function parseCents(value: string): number | null {
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(value.replace(/[$,\s]/g, ""));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
}

export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}$${Math.trunc(abs / 100).toLocaleString("en-US")}.${String(abs % 100).padStart(2, "0")}`;
}
/** For the value of a form field: 107250 to "1072.50". */
export const centsInput = (cents: number | null | undefined) => (cents === null || cents === undefined ? "" : formatCents(cents).replace(/[$,]/g, ""));
/** 765 to "7.65%". */
export const formatShare = (bp: number) => `${centsInput(bp).replace(/\.?0+$/, "")}%`;

export type PlacementInfo = {
  id: string;
  person: string;
  job: string;
  client: string | null;
  bill_to: string | null;
  bill_to_name: string | null;
  arrangement: string;
  start_date: string;
  end_date: string | null;
  status: "active" | "ended" | "cancelled";
};
export type Terms = {
  id: string;
  placement_id: string;
  effective_from: string;
  bill_cents: number;
  pay_cents: number;
  ot_bill_cents: number | null;
  ot_pay_cents: number | null;
  vendor_cents: number;
  burden_bp: number;
  commission_bp: number;
  commission_to: string | null;
};
export type WorkEntry = {
  id: string;
  placement_id: string;
  kind: "hours" | "fee";
  period_start: string;
  period_end: string;
  hours: number;
  ot_hours: number;
  fee_cents: number | null;
  note: string | null;
  status: "entered" | "approved" | "void";
  void_reason: string | null;
  bill_cents: number | null;
  pay_cents: number | null;
  burden_cents: number | null;
  vendor_cents: number | null;
  commission_cents: number | null;
  commission_to: string | null;
  commission_paid_on: string | null;
  invoice_id: string | null;
};
export type Invoice = { id: string; number: number; bill_to: string; bill_to_name: string; issued_on: string; due_on: string; total_cents: number; status: "open" | "void"; void_reason: string | null; paid_cents: number };
export type Payment = { id: string; amount_cents: number; received_on: string; note: string | null };
export type Split = {
  id: string;
  name: string;
  placement_id: string | null;
  basis: "revenue" | "margin";
  counted_on: "invoiced" | "collected";
  effective_from: string;
  effective_to: string | null;
  status: "draft" | "approved" | "ended" | "discarded";
  notes: string | null;
  split_shares: { position: number; name: string; share_bp: number }[];
  allocations: { id: string; through: string; base_cents: number; status: "draft" | "approved" | "void"; void_reason: string | null; created_at: string; allocation_lines: { position: number; name: string; share_bp: number; amount_cents: number }[] }[];
};
export type Summary = Record<"revenue" | "pay" | "burden" | "vendor" | "commission" | "expenses" | "invoiced" | "collected" | "outstanding" | "overdue", number>;

export const invoiceNo = (n: number) => `INV-${String(n).padStart(4, "0")}`;
export const BASIS_LABEL = { revenue: "Revenue: everything billed", margin: "Margin: billed minus pay, burden, vendor fee and commission" } as const;
export const COUNTED_LABEL = { invoiced: "When it is invoiced", collected: "When the client pays" } as const;
export const EXPENSE_CATEGORIES = ["Software", "Job boards", "Marketing", "Travel", "Office", "Insurance", "Legal and accounting", "Taxes", "Other"] as const;

export type InvoiceState = { label: string; tone: "green" | "amber" | "red" | "slate" | "blue" };
export function invoiceState(i: Pick<Invoice, "status" | "total_cents" | "paid_cents" | "due_on">, today: string): InvoiceState {
  if (i.status === "void") return { label: "Cancelled", tone: "slate" };
  if (i.paid_cents >= i.total_cents) return { label: "Paid", tone: "green" };
  if (i.due_on < today) return { label: "Overdue", tone: "red" };
  return i.paid_cents > 0 ? { label: "Part paid", tone: "amber" } : { label: "Open", tone: "blue" };
}

/** Adds days to a calendar day such as 2026-12-24. */
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

const amount = (message: string) =>
  text(20).transform((v, ctx) => {
    if (v === null) return null;
    const cents = parseCents(v);
    if (cents === null) ctx.addIssue({ code: "custom", message });
    return cents;
  });
const rate = amount("Enter rates such as 72.50");
const percent = text(10).transform((v, ctx) => {
  const bp = v === null ? 0 : parseCents(v.replace("%", ""));
  if (bp === null || bp > 10000) ctx.addIssue({ code: "custom", message: "Enter percentages from 0 to 100, such as 7.65" });
  return bp;
});
const need = <T>(v: T | null) => v !== null;
const day = (message: string) => text(10).refine((v) => v === null || z.iso.date().safeParse(v).success, message);
const dayRequired = (message: string) => day(message).refine(need, message);
const hours = text(7)
  .transform((v) => v ?? "0")
  .refine((v) => /^\d{1,3}(\.\d{1,2})?$/.test(v), "Enter hours such as 37.5");
export const reasonSchema = z.object({ reason: z.string().trim().min(3, "Enter a reason").max(500, "Must be 500 characters or fewer") });

export const termsSchema = z.object({
  effective_from: dayRequired("Enter the first day of these rates"),
  bill: rate.refine(need, "Enter the bill rate"),
  pay: rate.refine(need, "Enter the pay rate"),
  ot_bill: rate,
  ot_pay: rate,
  vendor: rate,
  burden: percent,
  commission: percent,
  commission_to: id,
});
export const hoursSchema = z.object({
  period_start: dayRequired("Enter the first day"),
  period_end: dayRequired("Enter the last day"),
  hours,
  ot_hours: hours,
  note: text(500),
});
export const feeSchema = z.object({ day: dayRequired("Enter the day of the fee"), amount: amount("Enter an amount such as 15000").refine(need, "Enter the amount"), note: text(500) });
export const invoiceSchema = z.object({ issued_on: dayRequired("Enter the invoice date"), due_on: dayRequired("Enter the due date") });
export const paymentSchema = z.object({
  type: z.enum(["payment", "refund"]).default("payment"),
  amount: amount("Enter an amount such as 1500.00").refine(need, "Enter an amount"),
  received_on: dayRequired("Enter the day of the payment"),
  note: text(500),
});
export const commissionSchema = z.object({ paid_on: day("Enter a valid day") });
export const expenseSchema = z.object({
  spent_on: dayRequired("Enter the day"),
  category: z.enum(EXPENSE_CATEGORIES, "Choose a category"),
  amount: amount("Enter an amount such as 99.00").refine(need, "Enter the amount"),
  description: text(300),
});
export const splitSchema = z.object({
  name: z.string().trim().min(1, "Give the agreement a name").max(160, "Name must be 160 characters or fewer"),
  placement_id: id,
  basis: z.enum(["revenue", "margin"], "Choose what is shared"),
  counted_on: z.enum(["invoiced", "collected"], "Choose when it counts"),
  effective_from: dayRequired("Enter the first day"),
  notes: text(2000),
});
export const allocateSchema = z.object({ through: dayRequired("Enter the day to share up to") });
export const endSplitSchema = z.object({ last_day: dayRequired("Enter the last day") });
export const requestKey = idRequired("Refresh the page and try again");

/** The parties of a split, from repeated fields. Empty rows are left out. */
export function readShares(names: string[], shares: string[]): { error: string } | { names: string[]; shares: number[] } {
  const rows = names.map((name, i) => ({ name: name.trim(), share: (shares[i] ?? "").trim() })).filter((r) => r.name || r.share);
  if (!rows.length) return { error: "Add at least one party" };
  if (rows.some((r) => !r.name)) return { error: "Every party needs a name" };
  if (rows.some((r) => r.name.length > 160)) return { error: "Names must be 160 characters or fewer" };
  const bps = rows.map((r) => parseCents(r.share.replace("%", "")));
  if (bps.some((b) => !b)) return { error: "Enter every share as a percentage, such as 90" };
  const total = bps.reduce<number>((s, b) => s + (b ?? 0), 0);
  if (total !== 10000) return { error: `The shares add up to ${formatShare(total)}. They must add up to 100%.` };
  return { names: rows.map((r) => r.name), shares: bps as number[] };
}
