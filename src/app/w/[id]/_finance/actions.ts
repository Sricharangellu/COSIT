"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import {
  allocateSchema,
  commissionSchema,
  endSplitSchema,
  expenseSchema,
  feeSchema,
  hoursSchema,
  invoiceSchema,
  paymentSchema,
  readShares,
  reasonSchema,
  requestKey,
  splitSchema,
  termsSchema,
} from "@/lib/finance";
import type { FormState } from "@/lib/validation";
import { changer, uuid } from "../_crm/action-helpers";

// Every calculation and rule is in the database. These actions pass on what was typed and show the database's answer.


const change = changer("finance.write");
const nothing = z.object({});
const key = (formData: FormData) => requestKey.parse(formData.get("$key"));

export async function setTerms(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    termsSchema,
    formData,
    (ctx, t) =>
      ctx.supabase.rpc("set_placement_terms", {
        p_placement: uuid(formData, "$id"),
        p_from: t.effective_from,
        p_bill: t.bill,
        p_pay: t.pay,
        p_ot_bill: t.ot_bill,
        p_ot_pay: t.ot_pay,
        p_vendor: t.vendor,
        p_burden_bp: t.burden,
        p_commission_bp: t.commission,
        p_commission_to: t.commission_to,
      }),
    "Rates saved.",
  );
}

export async function addHours(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    hoursSchema,
    formData,
    (ctx, h) => ctx.supabase.rpc("add_hours", { p_placement: uuid(formData, "$id"), p_start: h.period_start, p_end: h.period_end, p_hours: h.hours, p_ot: h.ot_hours, p_note: h.note }),
    "Hours added. They still need approval.",
  );
}

export async function addFee(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    feeSchema,
    formData,
    (ctx, f) => ctx.supabase.rpc("add_fee", { p_placement: uuid(formData, "$id"), p_day: f.day, p_amount: f.amount, p_note: f.note }),
    "Fee added. It still needs approval.",
  );
}

export async function approveEntry(_: FormState, formData: FormData): Promise<FormState> {
  return change(nothing, formData, (ctx) => ctx.supabase.rpc("approve_entry", { p_entry: uuid(formData, "$id") }), "Approved.");
}

/** Cancels one record, with a reason. Nothing is deleted. */
export async function cancelRecord(_: FormState, formData: FormData): Promise<FormState> {
  const what = z.enum(["entry", "invoice", "expense", "allocation"]).parse(formData.get("$what"));
  const id = uuid(formData, "$id");
  return change(
    reasonSchema,
    formData,
    (ctx, { reason }) =>
      what === "allocation"
        ? ctx.supabase.rpc("decide_allocation", { p_allocation: id, p_approve: false, p_reason: reason })
        : ctx.supabase.rpc(`void_${what}`, { [`p_${what}`]: id, p_reason: reason }),
    "Cancelled.",
  );
}

export async function createInvoice(_: FormState, formData: FormData): Promise<FormState> {
  const entries = z.array(z.uuid()).max(500).parse(formData.getAll("$entry"));
  if (!entries.length) return { error: "Choose the hours or fees to invoice." };
  let created = "";
  const state = await change(
    invoiceSchema,
    formData,
    async (ctx, i) => {
      const made = await ctx.supabase.rpc("create_invoice", { ws: ctx.ws, p_entries: entries, p_issued: i.issued_on, p_due: i.due_on });
      if (!made.error) created = `/w/${ctx.ws}/finance/invoices/${made.data}`;
      return made;
    },
    "",
  );
  if (created) redirect(created);
  return state;
}

export async function recordPayment(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    paymentSchema,
    formData,
    (ctx, p) =>
      ctx.supabase.rpc("record_payment", {
        p_invoice: uuid(formData, "$id"),
        p_amount: p.type === "refund" ? -p.amount! : p.amount,
        p_received: p.received_on,
        p_note: p.note,
        p_key: key(formData),
      }),
    "Saved.",
  );
}

export async function markCommission(_: FormState, formData: FormData): Promise<FormState> {
  return change(commissionSchema, formData, (ctx, c) => ctx.supabase.rpc("mark_commission", { p_entry: uuid(formData, "$id"), p_paid_on: c.paid_on }), "Saved.");
}

export async function addExpense(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    expenseSchema,
    formData,
    (ctx, e) => ctx.supabase.rpc("add_expense", { ws: ctx.ws, p_day: e.spent_on, p_category: e.category, p_description: e.description, p_amount: e.amount, p_key: key(formData) }),
    "Expense added.",
  );
}

export async function createSplit(_: FormState, formData: FormData): Promise<FormState> {
  const parties = readShares(formData.getAll("$party").map(String), formData.getAll("$share").map(String));
  return change(
    splitSchema,
    formData,
    async (ctx, s) =>
      "error" in parties
        ? parties
        : ctx.supabase.rpc("create_split", {
            ws: ctx.ws,
            p_name: s.name,
            p_placement: s.placement_id,
            p_basis: s.basis,
            p_counted_on: s.counted_on,
            p_from: s.effective_from,
            p_notes: s.notes,
            p_names: parties.names,
            p_shares: parties.shares,
          }),
    "Agreement saved as a draft.",
  );
}

export async function decideSplit(_: FormState, formData: FormData): Promise<FormState> {
  const action = z.enum(["approve", "discard"]).parse(formData.get("$action"));
  return change(nothing, formData, (ctx) => ctx.supabase.rpc("decide_split", { p_agreement: uuid(formData, "$id"), p_action: action, p_last_day: null }), "Saved.");
}

export async function endSplit(_: FormState, formData: FormData): Promise<FormState> {
  return change(endSplitSchema, formData, (ctx, e) => ctx.supabase.rpc("decide_split", { p_agreement: uuid(formData, "$id"), p_action: "end", p_last_day: e.last_day }), "Agreement ended.");
}

export async function createAllocation(_: FormState, formData: FormData): Promise<FormState> {
  return change(allocateSchema, formData, (ctx, a) => ctx.supabase.rpc("create_allocation", { p_agreement: uuid(formData, "$id"), p_through: a.through }), "Draft ready below.");
}

export async function approveAllocation(_: FormState, formData: FormData): Promise<FormState> {
  return change(nothing, formData, (ctx) => ctx.supabase.rpc("decide_allocation", { p_allocation: uuid(formData, "$id"), p_approve: true, p_reason: null }), "Approved.");
}
