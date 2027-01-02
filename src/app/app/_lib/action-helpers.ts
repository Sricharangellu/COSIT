import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { requireUser } from "@/lib/auth";
import { formatDate } from "@/components/ui";
import { RTR_LABEL, SENT_TO_CLIENT, formatRate, wouldDuplicate, type RateUnit, type RtrStatus, type SubmissionStatus } from "@/lib/domain";
import { statusLabel } from "@/lib/stages";
import type { Submission } from "@/lib/types";
import { logError } from "@/lib/log";
import { getTimeZone } from "@/lib/request-timezone";
import { duplicateReasonSchema, isActive, onRoute, rtrQuestion, rtrStep, sameRoute, type RouteRow, type RtrRow } from "@/lib/submission-rules";
import { changedSince } from "@/lib/seen";
import { dayKey, localToIso } from "@/lib/timezone";
import type { FormState } from "@/lib/validation";

// What the actions in src/app/app share. Never add "use server" here: every function exported from such a file can be called by
// anyone over the network, and these trust that the action has already called requireUser().

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];
type DbError = { code?: string; message: string } | null;

export function dbFailure(error: DbError, duplicateMessage = "That already exists."): FormState {
  if (error?.code === "23505") return { error: duplicateMessage };
  if (error?.code === "P0001") return { error: error.message }; // written for the person, in the migrations
  if (error?.code === "23503") return { error: "A linked record no longer exists. Refresh and try again." };
  return { error: `Something went wrong saving that. Please try again. Reference: ${logError("personal records", error)}` };
}

/** Ends an action that changes or deletes one record. The person must learn when it did not happen. */
export function finish({ data, error }: { data: unknown[] | null; error: DbError }, failed: string): FormState {
  if (error?.code === "P0001") return { error: error.message }; // written for the person, in the migrations
  if (error) return { error: `${failed} Please try again. Reference: ${logError("personal records", error)}` };
  if (!data?.length) return { error: "That no longer exists. Refresh the page." };
  refresh();
  return { ok: true };
}

/** datetime-local inputs carry no zone, so read them in the visitor's. */
export async function zoned(formData: FormData, key: string) {
  const value = formData.get(key);
  if (typeof value === "string" && value) formData.set(key, localToIso(value, await getTimeZone()));
}

/** Ends an edit. The form stays as it is when nothing was saved. */
export function edited({ data, error }: { data: unknown[] | null; error: DbError }, duplicateMessage?: string): FormState {
  return error ? dbFailure(error, duplicateMessage) : finish({ data, error }, "Nothing was saved.");
}

const idSchema = z.uuid();
export function getId(formData: FormData, key = "id"): string {
  const parsed = idSchema.safeParse(formData.get(key));
  if (!parsed.success) throw new Error("Invalid id");
  return parsed.data;
}

export function refresh(...paths: string[]) {
  revalidatePath("/app", "layout");
  for (const p of paths) revalidatePath(p);
}

/** Stamped once, by the first status that means it was sent. Rejected and Withdrawn keep what there is: neither says that it was sent. */
export function submittedAt(status: SubmissionStatus, existing: string | null | undefined) {
  if (status === "prospect") return { submitted_at: null };
  return existing || !SENT_TO_CLIENT.has(status) ? {} : { submitted_at: new Date().toISOString() };
}

/**
 * The database deletes every activity that is linked to a deleted company, contact, job or submission. Call this before the delete: it
 * detaches the activities that also belong to something else, so that history stays. If the delete then fails, they have
 * lost only the link. Tasks need nothing: the database only unlinks them.
 */
export function keepSharedActivities(supabase: Supabase, column: "company_id" | "contact_id" | "job_id" | "submission_id", ids: string[]) {
  const others = ["company_id", "contact_id", "job_id", "submission_id"].filter((c) => c !== column);
  return supabase.from("activities").update({ [column]: null }).in(column, ids).or(others.map((c) => `${c}.not.is.null`).join(","));
}

type JobRoute = RouteRow & Pick<Submission, "status" | "pipeline_stage"> & {
  submitted_at: string | null;
  rate: number | null;
  rate_unit: RateUnit;
  rtr: RtrStatus;
  rtr_expires_on: string | null;
  duplicate_reason: string | null;
  vendor: { name: string } | null;
  recruiter: { full_name: string } | null;
  job: { title: string } | null;
};
type Next = RtrRow & { id?: string; job_id: string };
type Before = RtrRow;

const cannotCheck = (error: DbError): FormState => ({
  error: `We couldn't check for an existing submission. Nothing was saved. Try again. Reference: ${logError("personal records", error)}`,
});

/** Every submission of the job, as the questions before saving need them. */
async function routesOf(supabase: Supabase, jobId: string): Promise<{ rows: JobRoute[]; refused?: undefined } | { rows?: undefined; refused: FormState }> {
  const { data, error } = await supabase
    .from("submissions")
    .select("id, status, pipeline_stage, vendor_id, created_at, submitted_at, rate, rate_unit, rtr, rtr_expires_on, duplicate_reason, vendor:companies(name), recruiter:contacts(full_name), job:jobs(title)")
    .eq("job_id", jobId);
  if (error) return { refused: cannotCheck(error) };
  return { rows: data as unknown as JobRoute[] };
}

/** One that was sent another way. An exception through the same vendor is no second route. */
const sentAnotherWay = (rows: JobRoute[], next: Next) => wouldDuplicate(rows.filter((r) => r.vendor_id !== next.vendor_id), next.id ?? "", next.status);
const willBeSent = (next: Next, before?: Before) => SENT_TO_CLIENT.has(next.status) && !(before && SENT_TO_CLIENT.has(before.status));

/** The warning about a submission that this job already has through the same vendor. */
async function conflictWith(supabase: Supabase, rows: JobRoute[], next: Next, before?: Before, rtr?: string[] | null): Promise<FormState> {
  const [found, ...others] = onRoute(rows, next) as [JobRoute, ...JobRoute[]];
  const timeZone = await getTimeZone();
  const day = (value: string) => formatDate(value, false, timeZone);
  const mode = before ? "update" : "create";
  const kind = isActive(found) ? "active" : "closed";
  const sent = willBeSent(next, before) ? sentAnotherWay(rows, next) : null;
  let closedOn: string | null = null;
  if (kind === "closed") {
    // Without an old value it was added like this, and the day it was closed is not known.
    const { data, error } = await supabase
      .from("job_events")
      .select("created_at")
      .eq("submission_id", found.id)
      .eq("kind", "status")
      .eq("new_value", found.status)
      .not("old_value", "is", null)
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle<{ created_at: string }>();
    if (error) return cannotCheck(error);
    closedOn = data && day(data.created_at);
  }
  const twice = "Many clients reject candidates who arrive twice.";
  const error = `Nothing was saved. This job already has ${next.vendor_id ? "a submission through this vendor" : "a direct application"}.`;
  return {
    error,
    fieldErrors: { duplicate: error }, // shown in the question itself; a form without the question shows `error`
    conflict: {
      mode,
      kind,
      id: found.id,
      job_id: next.job_id,
      title: found.job?.title ?? "This job",
      vendor: next.vendor_id ? (found.vendor?.name ?? "This vendor") : null,
      facts: [
        { label: "Status", value: statusLabel(found.status, found) },
        { label: "Rate", value: found.rate === null ? "No rate" : formatRate(found.rate, found.rate_unit) },
        found.submitted_at ? { label: "Submitted", value: `Submitted ${day(found.submitted_at)}` } : { label: "Added", value: `Not sent yet, added ${day(found.created_at)}` },
        { label: "RTR", value: `RTR ${RTR_LABEL[found.rtr].toLowerCase()}` },
        ...(found.recruiter ? [{ label: "Recruiter", value: `Recruiter ${found.recruiter.full_name}` }] : []),
      ],
      ...(closedOn ? { closedOn } : {}),
      ...(others.length ? { others: others.map((o) => ({ id: o.id, label: `${statusLabel(o.status, o)}, ${day(o.submitted_at ?? o.created_at)}` })) } : {}),
      // Only with a way to go on. Otherwise there is nothing to decide about the other vendor yet.
      ...(sent && (mode === "create" || kind === "closed")
        ? { alsoSent: `${sent.vendor_id ? `${sent.vendor?.name ?? "Another vendor"} has also sent you to this job.` : "You also applied directly to this job."} ${twice}` }
        : {}),
      ...(rtr && (mode === "create" || kind === "closed") ? { rtrAlso: rtr.join("\n") } : {}),
      submitAs: next.status,
    },
  };
}

/**
 * The questions before a submission is saved. First: this job already has one through the same vendor. Then: another vendor already sent
 * the person, or has the signed right to represent them, and many clients reject someone who arrives twice. Each question has an answer of
 * its own, so that a yes to one is never a yes to another. Returns the question, or what an exception saves with the submission.
 * `before` is the saved submission when it is a change; the database then allows no second active one.
 */
export async function askBeforeSaving(
  supabase: Supabase,
  formData: FormData,
  next: Next,
  before?: Before,
): Promise<{ ask: FormState; exception?: undefined } | { ask?: undefined; exception: { duplicate_of?: string; duplicate_reason?: string } }> {
  const moved = !before || before.vendor_id !== next.vendor_id;
  const checkRoute = !before || (isActive(next) && (moved || !isActive(before)));
  const sends = willBeSent(next, before);
  const timeZone = await getTimeZone();
  const today = dayKey(new Date(), timeZone);
  if (!checkRoute && !sends && !rtrStep(next, before, today)) return { exception: {} };
  const { rows, refused } = await routesOf(supabase, next.job_id);
  if (refused) return { ask: refused };
  const rtr = rtrQuestion(rows, next, before, today, (value) => formatDate(value, false, "UTC"));
  const answered = String(formData.get("$rtrAlso") ?? "").split(/\r?\n/);
  const askRtr = rtr?.some((line) => !answered.includes(line)) ?? false;

  const found = checkRoute ? sameRoute(rows, next) : null;
  const mayReopen = !moved && (found?.kind === "closed" || rows.some((r) => r.id === next.id && r.duplicate_reason)); // its reason was given
  if (found && !mayReopen) {
    const question = await conflictWith(supabase, rows, next, before, rtr);
    if (!question.conflict) return { ask: question }; // the check failed
    const chosen = found.kind === "closed" ? formData.get("$again") === found.row.id : !before && formData.get("$duplicateOf") === found.row.id;
    if (!chosen) return { ask: question };
    let exception = {};
    if (found.kind === "active") {
      const reason = duplicateReasonSchema.safeParse(formData.get("duplicate_reason") ?? "");
      if (!reason.success) {
        const message = reason.error.issues[0]!.message;
        return { ask: { ...question, fieldErrors: { ...question.fieldErrors, duplicate_reason: message } } };
      }
      exception = { duplicate_of: found.row.id, duplicate_reason: reason.data };
    }
    return (question.conflict.alsoSent && !formData.get("$allowDuplicate")) || askRtr ? { ask: question } : { exception };
  }

  const sent = sends ? sentAnotherWay(rows, next) : null;
  if (!(sent && !formData.get("$allowDuplicate")) && !askRtr) return { exception: {} };
  // Together, also when one of them was answered: the form sends the answers of the last question only.
  const who = sent && (sent.vendor_id ? `Already sent by ${sent.vendor?.name ?? "another vendor"}.` : "You already applied directly.");
  const duplicate = [who, ...(rtr ?? ["Many clients reject candidates who arrive twice."]), "Nothing was saved yet."].filter(Boolean).join(" ");
  return { ask: { error: duplicate, fieldErrors: { duplicate, ...(sent ? { duplicateStatus: next.status } : {}), ...(rtr ? { rtrAlso: rtr.join("\n") } : {}) } } };
}

/** After the database refused a second active submission (23505): show the one that was saved meanwhile. */
export async function explainConflict(supabase: Supabase, next: Next, before?: Before): Promise<FormState> {
  const { rows, refused } = await routesOf(supabase, next.job_id);
  if (refused) return refused;
  if (sameRoute(rows, next)?.kind === "active") return conflictWith(supabase, rows, next, before);
  return { error: "Nothing was saved: the submissions of this job changed at the same moment. Try again." };
}

const changedElsewhere = (what: string): FormState => {
  refresh(); // the form shows what was saved elsewhere; what was typed in other fields stays
  return { error: `Nothing was saved: ${what} after you opened this form. Check the form, then save again.` };
};
export const statusChanged = (now: Pick<Submission, "status" | "pipeline_stage">) => changedElsewhere(`the status changed to ${statusLabel(now.status, now)}`);
export const submissionChanged = () => changedElsewhere("this submission changed");

/**
 * Saves only while the submission is still as the person saw it, for another save at the same moment. A form gives `updated_at` too, always as
 * the text the database gave: a Date would lose its last digits.
 */
export async function saveIfUnchanged(supabase: Supabase, id: string, seen: { status: SubmissionStatus; updated_at?: string }, values: object) {
  const update = supabase.from("submissions").update(values).eq("id", id).eq("status", seen.status);
  const saved = await (seen.updated_at === undefined ? update : update.eq("updated_at", seen.updated_at)).select("id");
  if (saved.error || saved.data.length) return { saved };
  const now = await supabase.from("submissions").select("status, pipeline_stage").eq("id", id).maybeSingle<Pick<Submission, "status" | "pipeline_stage">>();
  if (now.error) return { saved, refused: dbFailure(now.error) };
  if (!now.data) return { saved };
  return { saved, refused: now.data.status === seen.status ? submissionChanged() : statusChanged(now.data) };
}

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);

/**
 * Checks that an edit form is not older than the record, in the columns that it writes (src/lib/seen.ts). Call it before any other question,
 * so that nobody answers one for a save that cannot happen. `save` writes only while the record is still as it was checked.
 * `refill: false`: the page does not show the newer values, because that would also replace what was typed.
 */
export async function openEdit(
  supabase: Supabase,
  table: "companies" | "contacts" | "jobs",
  id: string,
  formData: FormData,
  values: object,
  labels: Readonly<Record<string, string>>,
  { refill = true } = {},
): Promise<{ refused: FormState; save?: undefined } | { refused?: undefined; save: () => Promise<{ data: unknown[] | null; error: DbError; refused?: FormState }> }> {
  const check = async (): Promise<{ refused: FormState } | { refused?: undefined; at: string }> => {
    const now = await supabase.from(table).select([...Object.keys(labels), "updated_at"].join(", ")).eq("id", id).maybeSingle<{ updated_at: string }>();
    if (now.error || !now.data) return { refused: finish({ data: null, error: now.error }, "Nothing was saved.") };
    const changed = changedSince(formData, now.data, values, labels);
    if (!changed) return { at: now.data.updated_at };
    if (changed === "no proof") return { refused: { error: "Nothing was saved. This page is from before an update of COSIT. Copy what you typed, reload the page and try again." } };
    const what = `Nothing was saved. Changed elsewhere after you opened this form: ${list(changed.fields)}.`;
    if (!refill) return { refused: { error: `${what} Copy what you typed, reload the page and try again.` } };
    refresh(); // fields that the person did not touch show the newer values
    return { refused: { error: `${what} Check the form, then save again.`, seen: changed.seen, ...(changed.newer.length ? { newer: changed.newer } : {}) } };
  };
  const first = await check();
  if (first.refused) return first;
  return {
    save: async () => {
      let { at } = first;
      // A save at the same moment can be about other fields, such as archiving. Then the second try is fine.
      for (let tries = 0; tries < 2; tries++) {
        const saved = await supabase.from(table).update(values).eq("id", id).eq("updated_at", at).select("id");
        if (saved.error || saved.data.length) return saved;
        const again = await check();
        if (again.refused) return { data: null, error: null, refused: again.refused };
        at = again.at;
      }
      return { data: null, error: null, refused: { error: "Nothing was saved: this record is being changed elsewhere right now. Try again." } };
    },
  };
}
