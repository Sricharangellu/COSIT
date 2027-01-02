"use server";

import { z } from "zod";
import { formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { SENT_TO_CLIENT } from "@/lib/domain";
import { sentDates } from "@/lib/job-search";
import { getTimeZone } from "@/lib/request-timezone";
import { MOVES, moveLabel, moveOf, moveQuestion, moveSummary, stageChange, type Movable, type Move } from "@/lib/stages";
import { dayKey } from "@/lib/timezone";
import { optDay, parseForm, type FormState } from "@/lib/validation";
import { askBeforeSaving, explainConflict, finish, refresh, saveIfUnchanged } from "./_lib/action-helpers";

/** `confirm`: one line for each reason to ask. The answer sends it back as $confirmed. */
export type MoveState = FormState & {
  /** The submission, when it moved or was found somewhere else than the page showed. */
  id?: string;
  now?: Move;
  /** Another vendor already sent it. The answer also sends $allowDuplicate. */
  twice?: boolean;
  /** Another vendor has a signed RTR, one a line. The answer sends it back as $rtrAlso. */
  rtrAlso?: string;
  /** It becomes sent with this move: the day to offer for `sent_on`. */
  sentOn?: string;
  /** What is worth recording next, and the field for it on the page of the submission. */
  next?: { label: string; field: string };
};

type Current = Movable & { id: string; job_id: string; updated_at: string; job: { title: string; end_client: { name: string } | null } | null; vendor: { name: string } | null };

const FAILED = "Nothing was saved.";
const moveSchema = z.object({ id: z.uuid(), stage: z.enum(MOVES) });
const sentSchema = z.object({ sent_on: optDay });

/** Somebody else, or another tab, was faster. The page shows where it is now. */
function elsewhere(current: Current): MoveState {
  refresh();
  const now = moveOf(current);
  return { error: `Nothing was saved: the status is now ${moveLabel(now)}.`, id: current.id, now };
}

/**
 * Moves a submission to another stage. The database works the stage out, so this saves the status, RTR and the first contact that make it.
 * $from: "<pipeline_stage>:<status>" as the page showed it.
 */
export async function moveSubmission(_: FormState, formData: FormData): Promise<MoveState> {
  const { supabase } = await requireUser();
  const parsed = moveSchema.safeParse({ id: formData.get("id"), stage: formData.get("stage") });
  if (!parsed.success) return { error: "Choose a status from the list." };
  const { id, stage: to } = parsed.data;
  const read = () =>
    supabase
      .from("submissions")
      .select("id, job_id, vendor_id, status, pipeline_stage, rtr, rtr_expires_on, contacted_at, submitted_at, confirmed_on, updated_at, job:jobs(title, end_client:companies(name)), vendor:companies(name)")
      .eq("id", id)
      .maybeSingle<Current>();
  const { data: current, error } = await read();
  if (error || !current) return finish({ data: null, error }, FAILED);
  if (formData.get("$from") !== `${current.pipeline_stage}:${current.status}`) return elsewhere(current);

  const now = new Date();
  const change = stageChange(to, current, now.toISOString());
  if (!change) return { error: `${FAILED} The status is ${moveLabel(to)} already.` };
  if ("error" in change) return { error: `${FAILED} ${change.error}` };
  const { values } = change;
  const next = { id, job_id: current.job_id, vendor_id: current.vendor_id, status: values.status ?? current.status, rtr: values.rtr ?? current.rtr, rtr_expires_on: values.rtr_expires_on === undefined ? current.rtr_expires_on : values.rtr_expires_on };

  // First what cannot be answered with a yes: another active submission through the same vendor.
  const { ask } = await askBeforeSaving(supabase, formData, next, current);
  const other = ask && !ask.conflict ? ask.fieldErrors : undefined;
  if (ask && !other?.duplicate) return ask;

  const timeZone = await getTimeZone();
  // A day such as 2027-01-15 has no time zone.
  const day = (value: string) => formatDate(value, false, value.length === 10 ? "UTC" : timeZone);
  const question = moveQuestion(to, current, { vendor: current.vendor?.name ?? null, company: current.job?.end_client?.name ?? null, day });
  const becomesSent = SENT_TO_CLIENT.has(next.status) && !current.submitted_at;
  // The whole question, so that a yes to other dates than these does not count.
  const answered = String(formData.get("$confirmed") ?? "").split(/\r?\n/);
  if (other || question?.split("\n").some((line) => !answered.includes(line))) {
    return { confirm: [question, other?.duplicate].filter(Boolean).join("\n"), ...(other?.duplicateStatus ? { twice: true } : {}), ...(other?.rtrAlso ? { rtrAlso: other.rtrAlso } : {}), ...(becomesSent ? { sentOn: dayKey(now, timeZone) } : {}) };
  }

  if (becomesSent) {
    const sent = parseForm(sentSchema, formData);
    if (sent.error) return sent.error;
    const dates = sentDates({ status: next.status, sent_on: sent.data.sent_on, confirmed_on: current.confirmed_on }, null, now, timeZone);
    if ("error" in dates) return { error: dates.error, fieldErrors: { sent_on: dates.error } };
    values.submitted_at = dates.submitted_at;
  }

  const { saved, refused } = await saveIfUnchanged(supabase, id, current, values);
  if (refused) {
    const later = await read();
    return later.data && moveOf(later.data) !== moveOf(current) ? elsewhere(later.data) : refused;
  }
  if (saved.error?.code === "23505") return explainConflict(supabase, next, current);
  const done = finish(saved, FAILED);
  if (!done.ok) return done;
  const summary = moveSummary(current, values, day);
  return { ok: true, id, now: to, message: `${current.job?.title ?? "The submission"} moved to ${moveLabel(to)}.${summary ? ` ${summary}` : ""}`, ...nextOf(to, current) };
}

/** A move saves no interview and no expiry of the RTR. It leads to where they are entered. */
function nextOf(to: Move, before: Current): Pick<MoveState, "next"> {
  if (to === "rtr_signed" && !before.rtr_expires_on) return { next: { label: "Add when your RTR expires", field: `${before.id}-rtr_expires_on` } };
  if (to === "interview" && before.pipeline_stage !== "offer" && before.pipeline_stage !== "hired") return { next: { label: "Add the time of the interview", field: "interview-new-starts_at" } };
  return {};
}
