"use server";

import { requireUser } from "@/lib/auth";
import type { SubmissionStatus } from "@/lib/domain";
import { interviewTime, noInterviewReason, showInterviewTime } from "@/lib/interviews";
import { statusLabel } from "@/lib/stages";
import { getTimeZone } from "@/lib/request-timezone";
import { isTimeZone } from "@/lib/timezone";
import { interviewEditSchema, interviewSchema, parseForm, type FormState } from "@/lib/validation";
import { finish, getId, refresh } from "./_lib/action-helpers";

// Interviews of the person's own submissions. The database decides whether one can be added, moves the submission to Interviewing when it
// is, and writes the history. Nothing here changes a status.

const FAILED = "Nothing was saved.";
const GONE: FormState = { error: "That no longer exists. Refresh the page." };
type Status = { status: SubmissionStatus };

/** The zone the form named next to its times. What a person reads there is what is saved, also when they travel meanwhile. */
async function zoneOf(formData: FormData): Promise<string> {
  const shown = formData.get("$time_zone");
  return typeof shown === "string" && isTimeZone(shown) ? shown : getTimeZone();
}

const wrongTime = (error: string): FormState => ({ error, fieldErrors: { starts_at: error } });

export async function addInterview(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const submission_id = getId(formData, "submission_id");
  const parsed = parseForm(interviewSchema, formData);
  if (parsed.error) return parsed.error;
  const timeZone = await zoneOf(formData);
  const { iso: starts_at, error: refused } = interviewTime(parsed.data.starts_at, timeZone);
  if (refused !== undefined) return wrongTime(refused);

  const statusNow = () => supabase.from("submissions").select("status").eq("id", submission_id).maybeSingle<Status>();
  /** Why it cannot be added, or null. */
  const refusal = async (): Promise<{ state: FormState } | { state: null; status: SubmissionStatus }> => {
    const { data, error } = await statusNow();
    if (error) return { state: finish({ data: null, error }, FAILED) };
    if (!data) return { state: GONE };
    const reason = noInterviewReason(data.status);
    return reason ? { state: { error: `${FAILED} ${reason}` } } : { state: null, status: data.status };
  };
  const before = await refusal();
  if (before.state) return before.state;
  const { error } = await supabase.from("interviews").insert({ ...parsed.data, starts_at, submission_id, user_id: user.id });
  if (error) return (error.code === "P0001" ? (await refusal()).state : null) ?? finish({ data: null, error }, FAILED);
  refresh();
  const after = await statusNow(); // it is saved, so a failure here changes only what is said
  const moved = !after.error && after.data && after.data.status !== before.status;
  return {
    ok: true,
    message: `Interview added for ${showInterviewTime(starts_at, timeZone)}.${moved ? ` The status is now ${statusLabel(after.data!.status)}.` : ""}`,
  };
}

/** Moves an interview, records its result, or corrects its details. The status of the submission stays as it is. */
export async function updateInterview(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(interviewEditSchema, formData);
  if (parsed.error) return parsed.error;
  const read = () => supabase.from("interviews").select("starts_at, updated_at").eq("id", id).maybeSingle<{ starts_at: string; updated_at: string }>();
  const changed = (): FormState => {
    refresh(); // the form shows what was saved elsewhere; what was typed in other fields stays
    return { error: `${FAILED.slice(0, -1)}: this interview changed after you opened this form. Check the form, then save again.` };
  };
  const { data: current, error } = await read();
  if (error) return finish({ data: null, error }, FAILED);
  if (!current) return GONE;
  if (current.updated_at !== formData.get("$version")) return changed();
  const { iso: starts_at, error: refused } = interviewTime(parsed.data.starts_at, await zoneOf(formData), current.starts_at);
  if (refused !== undefined) return wrongTime(refused);
  const saved = await supabase.from("interviews").update({ ...parsed.data, starts_at }).eq("id", id).eq("updated_at", current.updated_at).select("id");
  if (!saved.error && !saved.data.length && (await read()).data) return changed();
  return finish(saved, FAILED);
}
