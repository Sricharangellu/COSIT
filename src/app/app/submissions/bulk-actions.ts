"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { BULK_STAGES, BULK_WORDS, bulkChange, followUpRefused, MAX_BULK, nameOf, type BulkValues } from "@/lib/bulk";
import { logError } from "@/lib/log";
import { STAGE_LABEL, STAGES, type Stage } from "@/lib/stages";
import type { SubmissionListRow } from "@/lib/types";
import { optDay, parseForm, type FormState } from "@/lib/validation";
import { formatDate } from "@/components/ui";
import { ReadError } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import { ACTIVE_STATUSES, holds, rtrHolders } from "@/lib/submission-rules";
import { dayKey } from "@/lib/timezone";
import { all } from "../_components/search-data";
import { refresh } from "../_lib/action-helpers";

/** `failed`: the ids that were not changed, so that they can stay selected. */
export type BulkState = FormState & { failed?: string[] };

const NOT_SAVED = "Nothing was saved.";
/** One field per submission: its id and the stage the person saw, so that a change made meanwhile is noticed. */
const itemSchema = z.string().transform((v) => v.split(":")).pipe(z.tuple([z.uuid(), z.enum(STAGES)]));
type Item = { id: string; seen: Stage };

function readItems(formData: FormData): Item[] | null {
  const result = z.array(itemSchema).min(1).max(MAX_BULK).safeParse(formData.getAll("item"));
  if (!result.success) return null;
  return [...new Map(result.data.map(([id, seen]) => [id, { id, seen }])).values()];
}

type Row = Pick<SubmissionListRow, "id" | "pipeline_stage" | "status" | "rtr" | "contacted_at" | "vendor_id" | "vendor_name" | "job_id" | "job_title" | "updated_at">;
const readRows = (supabase: SupabaseClient, ids: string[]) =>
  supabase.from("submission_list").select("id, pipeline_stage, status, rtr, contacted_at, vendor_id, vendor_name, job_id, job_title, updated_at").in("id", ids);

const changedTo = (stage: Stage) => `its status changed to ${STAGE_LABEL[stage]} meanwhile`;

/**
 * Reads the submissions, changes those for which `plan` gives values, and says of every other one why it stayed as it was. Equal changes are
 * saved together, each only while it is still as it was read. Someone else's id is answered like one that never existed.
 */
type Plan = (row: Row) => { values: BulkValues | { follow_up_on: string } } | { reason: string };
async function changeAll(supabase: SupabaseClient, items: Item[], planFor: (rows: Row[]) => Plan | Promise<Plan>, done: (n: number) => string): Promise<BulkState> {
  const ids = items.map((i) => i.id);
  const { data, error } = await readRows(supabase, ids);
  if (error) return { error: `${NOT_SAVED} Please try again. Reference: ${logError("personal records", error)}`, failed: ids };
  const rows = new Map((data as Row[]).map((r) => [r.id, r]));
  let plan: Plan;
  try {
    plan = await planFor([...rows.values()]);
  } catch (e) {
    if (!(e instanceof ReadError)) throw e;
    return { error: `${NOT_SAVED} Please try again. Reference: ${logError("personal records", e)}`, failed: ids };
  }
  const reasons = new Map<string, string>();
  const groups = new Map<string, { row: Row; values: object; ids: string[] }>();
  for (const { id, seen } of items) {
    const row = rows.get(id);
    if (!row) continue;
    const change = row.pipeline_stage === seen ? plan(row) : { reason: changedTo(row.pipeline_stage) };
    if ("reason" in change) {
      reasons.set(id, change.reason);
      continue;
    }
    // Use the exact database timestamp, not a Date, to avoid losing fractional-second precision.
    const key = JSON.stringify([row.updated_at, row.status, row.rtr, !row.contacted_at, change.values]);
    const group = groups.get(key) ?? { row, values: change.values, ids: [] };
    group.ids.push(id);
    groups.set(key, group);
  }

  const saved = new Set<string>();
  const missed: string[] = [];
  for (const { row, values, ids: group } of groups.values()) {
    const change = supabase.from("submissions").update(values).in("id", group).eq("status", row.status).eq("rtr", row.rtr).eq("updated_at", row.updated_at);
    // A first contact recorded meanwhile is not replaced.
    const result = await (row.contacted_at ? change : change.is("contacted_at", null)).select("id");
    if (result.error) {
      const reason = result.error.code === "P0001" ? result.error.message : `it could not be saved. Reference: ${logError("personal records", result.error)}`;
      for (const id of group) reasons.set(id, reason);
      continue;
    }
    for (const r of result.data) saved.add(r.id);
    missed.push(...group.filter((id) => !saved.has(id)));
  }
  if (missed.length) {
    // Changed or deleted between reading and saving.
    const now = await readRows(supabase, missed);
    if (now.error) {
      const reason = `it could not be saved. Reference: ${logError("personal records", now.error)}`;
      for (const id of missed) reasons.set(id, reason);
    } else {
      const later = new Map((now.data as Row[]).map((r) => [r.id, r.pipeline_stage]));
      for (const id of missed) {
        const stage = later.get(id);
        reasons.set(id, !stage ? "it no longer exists" : stage !== rows.get(id)!.pipeline_stage ? changedTo(stage) : "it was changed meanwhile");
      }
    }
  }

  const left = items.filter((i) => rows.has(i.id) && !saved.has(i.id));
  const gone = items.length - rows.size;
  const skipped = [...left.map((i) => `${nameOf(rows.get(i.id)!)}: ${reasons.get(i.id)}`), ...(gone ? [`${gone} no longer ${gone === 1 ? "exists" : "exist"}`] : [])];
  refresh();
  const failed = left.map((i) => i.id);
  if (!skipped.length) return { ok: true, message: done(saved.size), failed };
  const count = left.length + gone;
  const rest = `${count} ${count === 1 ? "was" : "were"} not changed:`;
  return { ok: true, message: saved.size ? `${done(saved.size)} ${rest}` : `${NOT_SAVED} ${rest}`, skipped, failed };
}

const CHOOSE = `Select 1 to ${MAX_BULK} submissions.`;

/** Changes the status of several submissions, or says for each why not. */
export async function bulkMove(_: FormState, formData: FormData): Promise<BulkState> {
  const { supabase } = await requireUser();
  const items = readItems(formData);
  if (!items) return { error: CHOOSE };
  const to = z.enum(BULK_STAGES).safeParse(formData.get("stage"));
  if (!to.success) return { error: "Choose a status from the list." };
  const at = new Date().toISOString();
  return changeAll(
    supabase,
    items,
    async (rows) => {
      const plan: Plan = (row) => bulkChange(to.data, row, at);
      return to.data === "rtr_pending" ? askedAlone(supabase, rows, plan) : plan;
    },
    BULK_WORDS[to.data].done,
  );
}

type Other = Parameters<typeof rtrHolders>[0][number] & { job_id: string };
/** A second vendor for a job with a signed RTR is a question for each one (rtrQuestion), so those stay as they are. */
async function askedAlone(supabase: SupabaseClient, rows: Row[], plan: Plan): Promise<Plan> {
  const jobs = [...new Set(rows.filter((r) => "values" in plan(r)).map((r) => r.job_id))];
  if (!jobs.length) return plan;
  const others = await all<Other>((from, to) =>
    supabase.from("submissions").select("id, job_id, vendor_id, status, rtr, rtr_expires_on, vendor:companies(name)").in("job_id", jobs).in("status", ACTIVE_STATUSES).order("id").range(from, to),
  );
  const today = dayKey(new Date(), await getTimeZone());
  return (row) => {
    const change = plan(row);
    const [holder] = "values" in change ? rtrHolders(others.filter((o) => o.job_id === row.job_id), row, today) : [];
    return holder ? { reason: `${holds(holder, (d) => formatDate(d, false, "UTC"))} Move this one on its own` } : change;
  };
}

const daySchema = z.object({ day: optDay });

export async function bulkFollowUp(_: FormState, formData: FormData): Promise<BulkState> {
  const { supabase } = await requireUser();
  const items = readItems(formData);
  if (!items) return { error: CHOOSE };
  const parsed = parseForm(daySchema, formData);
  if (parsed.error) return parsed.error;
  const day = parsed.data.day;
  if (!day) return { error: "Choose a date.", fieldErrors: { day: "Choose a date." } };
  return changeAll(
    supabase,
    items,
    () => (row) => {
      const reason = followUpRefused(row.pipeline_stage);
      return reason ? { reason } : { values: { follow_up_on: day } };
    },
    (n) => `Follow-up date set for ${n} submission${n === 1 ? "" : "s"}.`,
  );
}
