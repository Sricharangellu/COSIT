import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { requireUser } from "@/lib/auth";
import { SENT_TO_CLIENT, SUBMISSION_STATUS_LABEL, wouldDuplicate, type SubmissionStatus } from "@/lib/domain";
import { logError } from "@/lib/log";
import { getTimeZone } from "@/lib/request-timezone";
import { localToIso } from "@/lib/timezone";
import type { FormState } from "@/lib/validation";

// What the actions in src/app/app share. Never add "use server" here: every function exported from such a file can be called by
// anyone over the network, and these trust that the action has already called requireUser().

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];
type DbError = { code?: string; message: string } | null;

export function dbFailure(error: DbError, duplicateMessage = "That already exists."): FormState {
  if (error?.code === "23505") return { error: duplicateMessage };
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

/** A prospect has not been submitted; anything further gets stamped once. Withdrawing does not mean it was sent. */
export function submittedAt(status: string, existing: string | null | undefined) {
  if (status === "prospect") return { submitted_at: null };
  return existing || status === "withdrawn" ? {} : { submitted_at: new Date().toISOString() };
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

/** Many clients reject someone who arrives twice, so ask before a submission becomes the second one that was sent. */
export async function askBeforeDuplicate(
  supabase: Supabase,
  formData: FormData,
  next: { id?: string; job_id: string; vendor_id: string | null; status: SubmissionStatus },
  before: SubmissionStatus = "prospect",
): Promise<FormState | null> {
  if (formData.get("$allowDuplicate") || SENT_TO_CLIENT.has(before) || !SENT_TO_CLIENT.has(next.status)) return null;
  const { data, error } = await supabase
    .from("submissions")
    .select("id, status, vendor_id, vendor:companies(name)")
    .eq("job_id", next.job_id);
  if (error) return finish({ data: null, error }, "Nothing was saved.");
  const others = data as unknown as { id: string; status: SubmissionStatus; vendor_id: string | null; vendor: { name: string } | null }[];
  // The database refuses the same vendor twice, with its own message.
  if (others.some((s) => s.id !== next.id && s.vendor_id === next.vendor_id)) return null;
  const sent = wouldDuplicate(others, next.id ?? "", next.status);
  if (!sent) return null;
  const who = sent.vendor_id ? `Already sent by ${sent.vendor?.name ?? "another vendor"}.` : "You already applied directly.";
  const duplicate = `${who} Many clients reject candidates who arrive twice. Nothing was saved yet.`;
  return { error: duplicate, fieldErrors: { duplicate, duplicateStatus: next.status } };
}

export const statusChanged = (now: SubmissionStatus): FormState => {
  refresh(); // the form shows what was saved elsewhere; what was typed in other fields stays
  return { error: `Nothing was saved: the status changed to ${SUBMISSION_STATUS_LABEL[now]} after you opened this form. Check the form, then save again.` };
};

/** Saves only while the status is still the one the person saw, for another save at the same moment. */
export async function saveIfUnchanged(supabase: Supabase, id: string, before: SubmissionStatus, values: object) {
  const saved = await supabase.from("submissions").update(values).eq("id", id).eq("status", before).select("id");
  if (saved.error || saved.data.length) return { saved };
  const now = await supabase.from("submissions").select("status").eq("id", id).maybeSingle<{ status: SubmissionStatus }>();
  if (now.error) return { saved, refused: dbFailure(now.error) };
  return { saved, refused: now.data ? statusChanged(now.data.status) : undefined };
}
