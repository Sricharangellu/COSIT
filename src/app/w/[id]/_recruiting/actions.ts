"use server";

import { redirect } from "next/navigation";
import type { z } from "zod";
import { contactSchema } from "@/lib/crm";
import { SUBMISSION_STATUS_LABEL } from "@/lib/domain";
import {
  candidateSchema,
  checkSchema,
  closePlacementSchema,
  interviewResultSchema,
  interviewSchema,
  newSubmissionSchema,
  offerDecisionSchema,
  offerSchema,
  orgJobSchema,
  placementSchema,
  stageSchema,
  submissionChecksSchema,
  termsSchema,
} from "@/lib/recruiting";
import { parseForm, type FormState } from "@/lib/validation";
import { GONE, NO_ACCESS, companyId, failure, open, uuid, withTimes, type Ctx } from "../_crm/action-helpers";

// The rules (which checks are needed before approving, sending or placing someone) are enforced by the database, so
// these actions only pass on what was typed and show the database's answer.

type Result = { error: { code?: string; message: string } | null; data?: unknown };

/** Checks access and input, saves, and reports. `save` may return a form state itself, for example to ask something. */
async function change<S extends z.ZodType>(
  schema: S,
  formData: FormData,
  save: (ctx: Ctx, data: z.output<S>) => PromiseLike<Result | FormState>,
  message: string,
): Promise<FormState> {
  const ctx = await open(formData, "recruiting.write");
  if (ctx.denied) return NO_ACCESS;
  const parsed = parseForm(schema, formData);
  if (parsed.error) return parsed.error;
  const result = await save(ctx, parsed.data);
  if (typeof result.error === "string") return result as FormState;
  if (result.error) return failure(result.error as NonNullable<Result["error"]>);
  // An update that changed no row: the record is gone.
  if ("data" in result && Array.isArray(result.data) && !result.data.length) return GONE;
  ctx.refresh();
  return { ok: true, message };
}

// ---- candidates ---------------------------------------------------------------------------------------------------
export async function createCandidate(_: FormState, formData: FormData): Promise<FormState> {
  let created = "";
  const contactId = formData.get("$contact") ? uuid(formData, "$contact") : null;
  const state = await change(
    candidateSchema,
    formData,
    async (ctx, { employer_name, ...candidate }) => {
      let contact = contactId;
      if (!contact) {
        const person = parseForm(contactSchema.pick({ full_name: true, email: true, phone: true }), formData);
        if (person.error) return person.error;
        if (formData.get("$anyway") !== "yes") {
          const { data, error } = await ctx.supabase.rpc("similar_contacts", { ws: ctx.ws, p_name: person.data.full_name, p_email: person.data.email, p_phone: person.data.phone });
          if (error) return { error };
          const similar = (data as { id: string; full_name: string; email: string | null; phone: string | null }[]).map((c) => ({
            id: c.id,
            label: [c.full_name, c.email, c.phone].filter(Boolean).join(", "),
          }));
          if (similar.length) return { error: "This person may already be a contact. Open the contact to make them a candidate.", similar };
        }
        const added = await ctx.supabase.from("contacts").insert({ ...person.data, ...ctx.created, contact_type: "candidate" }).select("id").single();
        if (added.error) return added.error.code === "23505" ? { error: "A contact with this email already exists." } : added;
        contact = added.data.id as string;
      }
      const employer = await companyId(ctx, employer_name);
      const added =
        "error" in employer
          ? null
          : await ctx.supabase.from("candidates").insert({ ...candidate, ...ctx.created, contact_id: contact, employer_id: employer.id }).select("id").single();
      if (!added || added.error) {
        // Do not leave half a candidate behind.
        if (!contactId) await ctx.supabase.from("contacts").delete().eq("id", contact);
        if ("error" in employer) return employer.error;
        return added?.error?.code === "23505" ? { error: "This contact is already a candidate." } : { error: added!.error };
      }
      created = `/w/${ctx.ws}/candidates/${added.data.id}`;
      return { error: null };
    },
    "",
  );
  if (state.ok) redirect(created);
  return state;
}

export async function updateCandidate(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    candidateSchema,
    formData,
    async (ctx, { employer_name, ...candidate }) => {
      const employer = await companyId(ctx, employer_name);
      if ("error" in employer) return employer.error;
      return ctx.supabase.from("candidates").update({ ...candidate, employer_id: employer.id }).eq("id", uuid(formData, "$id")).select("id");
    },
    "Candidate saved.",
  );
}

export async function deleteCandidate(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData, "recruiting.write");
  if (ctx.denied) return NO_ACCESS;
  const { data, error } = await ctx.supabase.from("candidates").delete().eq("id", uuid(formData, "$id")).select("id");
  if (error?.code === "23503") return { error: "This candidate has submissions, so they cannot be deleted. Mark them as inactive instead." };
  if (error) return failure(error);
  if (!data.length) return GONE;
  ctx.refresh();
  redirect(`/w/${ctx.ws}/candidates`);
}

export async function setCheck(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    checkSchema,
    formData,
    (ctx, c) => ctx.supabase.rpc("set_candidate_check", { p_candidate: uuid(formData, "$id"), p_kind: c.kind, p_status: c.status, p_evidence: c.evidence, p_expires: c.expires_on }),
    "Check saved.",
  );
}

export async function approveCandidate(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData, "recruiting.write");
  if (ctx.denied) return NO_ACCESS;
  const { error } = await ctx.supabase.rpc("approve_candidate", { p_candidate: uuid(formData, "$id"), p_approve: formData.get("approve") === "yes" });
  if (error) return failure(error);
  ctx.refresh();
  return { ok: true };
}

// ---- jobs ---------------------------------------------------------------------------------------------------------
export async function saveJob(_: FormState, formData: FormData): Promise<FormState> {
  const id = formData.get("$id") ? uuid(formData, "$id") : null;
  let created = "";
  const state = await change(
    orgJobSchema,
    formData,
    async (ctx, { client_name, ...job }) => {
      const client = await companyId(ctx, client_name, "client");
      if ("error" in client) return client.error;
      const row = { ...job, end_client_id: client.id };
      if (id) return ctx.supabase.from("jobs").update(row).eq("id", id).select("id");
      const added = await ctx.supabase.from("jobs").insert({ ...row, ...ctx.created }).select("id").single();
      if (!added.error) created = `/w/${ctx.ws}/jobs/${added.data.id}`;
      return added;
    },
    "Job saved.",
  );
  if (created) redirect(created);
  return state;
}

// ---- submissions --------------------------------------------------------------------------------------------------
export async function createSubmission(_: FormState, formData: FormData): Promise<FormState> {
  let created = "";
  const state = await change(
    newSubmissionSchema,
    formData,
    async (ctx, link) => {
      const added = await ctx.supabase.from("submissions").insert({ ...link, ...ctx.created }).select("id").single();
      if (added.error?.code === "23505") return { error: "This candidate is already on this job." };
      if (!added.error) created = `/w/${ctx.ws}/submissions/${added.data.id}`;
      return added;
    },
    "",
  );
  if (created) redirect(created);
  return state;
}

export async function updateTerms(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    termsSchema,
    formData,
    async (ctx, { vendor_name, ...terms }) => {
      const vendor = await companyId(ctx, vendor_name);
      if ("error" in vendor) return vendor.error;
      return ctx.supabase.from("submissions").update({ ...terms, vendor_id: vendor.id }).eq("id", uuid(formData, "$id")).select("id");
    },
    "Saved.",
  );
}

export async function moveSubmission(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = stageSchema.safeParse({ status: formData.get("status") });
  return change(
    stageSchema,
    formData,
    (ctx, { status }) => ctx.supabase.from("submissions").update({ status }).eq("id", uuid(formData, "$id")).select("id"),
    parsed.success ? `Moved to ${SUBMISSION_STATUS_LABEL[parsed.data.status]}.` : "",
  );
}

export async function setSubmissionChecks(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    submissionChecksSchema,
    formData,
    (ctx, c) => ctx.supabase.rpc("set_submission_checks", { p_submission: uuid(formData, "$id"), p_rtr: c.rtr, p_agreed_on: c.agreed_on, p_eligible: c.eligible, p_note: c.note }),
    "Checks saved.",
  );
}

export async function createInterview(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    interviewSchema,
    await withTimes(formData, "starts_at"),
    (ctx, interview) => ctx.supabase.from("interviews").insert({ ...interview, ...ctx.created, submission_id: uuid(formData, "$id") }),
    "Interview added.",
  );
}

export async function updateInterview(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    interviewResultSchema,
    formData,
    (ctx, result) => ctx.supabase.from("interviews").update(result).eq("id", uuid(formData, "$id")).select("id"),
    "Interview saved.",
  );
}

export async function createOffer(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    offerSchema,
    formData,
    async (ctx, offer) => {
      const added = await ctx.supabase.from("offers").insert({ ...offer, ...ctx.created, submission_id: uuid(formData, "$id") });
      return added.error?.code === "23505" ? { error: "There is already an open or accepted offer. Close it first." } : added;
    },
    "Offer added.",
  );
}

export async function decideOffer(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    offerDecisionSchema,
    formData,
    (ctx, { status }) => ctx.supabase.from("offers").update({ status }).eq("id", uuid(formData, "$id")).select("id"),
    "Offer saved.",
  );
}

export async function createPlacement(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    placementSchema,
    formData,
    (ctx, p) => ctx.supabase.rpc("create_placement", { p_submission: uuid(formData, "$id"), p_start: p.start_date, p_end: p.end_date }),
    "Placement added.",
  );
}

export async function closePlacement(_: FormState, formData: FormData): Promise<FormState> {
  return change(
    closePlacementSchema,
    formData,
    (ctx, p) => ctx.supabase.rpc("close_placement", { p_placement: uuid(formData, "$id"), p_status: p.status, p_end: p.end_date, p_reason: p.reason }),
    "Placement closed.",
  );
}
