import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Badge, Card, CardTitle, Details, Field, Input, PageHeader, Select, Textarea, buttonClass } from "@/components/ui";
import { formatDay, formatWhen } from "@/lib/crm";
import { RTR_LABEL, RTR_STATUSES, SUBMISSION_STATUS_LABEL, formatRate } from "@/lib/domain";
import {
  ARRANGEMENT_LABEL,
  INTERVIEW_KINDS,
  INTERVIEW_KIND_LABEL,
  INTERVIEW_STATUSES,
  INTERVIEW_STATUS_LABEL,
  MANUAL_STAGES,
  OFFER_STATUS_LABEL,
  PLACEMENT_STATUS_LABEL,
  type Interview,
  type Offer,
  type OrgSubmission,
  type Placement,
} from "@/lib/recruiting";
import { must, recruitingPage } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";
import { personName } from "../../_crm/parts";
import { createInterview, createOffer, createPlacement, decideOffer, moveSubmission, setSubmissionChecks, updateInterview, updateTerms } from "../../_recruiting/actions";
import { CompanyInput, Facts, RateFields, SUBMISSION_COLUMNS, StageBadge } from "../../_recruiting/parts";

export const metadata: Metadata = { title: "Submission" };

export default async function SubmissionPage({ params }: { params: Promise<{ id: string; submissionId: string }> }) {
  const { id, submissionId } = await params;
  const { supabase, ctx } = await recruitingPage(id);
  if (!z.uuid().safeParse(submissionId).success) notFound();
  const s = must(await supabase.from("submissions").select(SUBMISSION_COLUMNS).eq("workspace_id", id).eq("id", submissionId).maybeSingle<OrgSubmission>());
  if (!s) notFound();
  const [interviewsRes, offersRes, placementsRes, companies] = await Promise.all([
    supabase.from("interviews").select("*").eq("submission_id", submissionId).order("starts_at").returns<Interview[]>(),
    supabase.from("offers").select("*").eq("submission_id", submissionId).order("created_at", { ascending: false }).returns<Offer[]>(),
    supabase.from("placements").select("*").eq("submission_id", submissionId).order("created_at", { ascending: false }).returns<Placement[]>(),
    ctx.write ? supabase.from("companies").select("name").eq("workspace_id", id).order("name").limit(500) : { data: [], error: null },
  ]);
  const interviews = must(interviewsRes);
  const offers = must(offersRes);
  const placements = must(placementsRes);
  const placed = placements.some((p) => p.status !== "cancelled");
  const withClient = ["submitted", "screening", "interviewing", "offer"].includes(s.status);
  const sent = withClient || s.status === "accepted";
  const liveOffer = offers.find((o) => o.status === "open" || o.status === "accepted");
  const name = s.candidate.contact.full_name;
  const hidden = <input type="hidden" name="$id" value={submissionId} />;
  const stages = MANUAL_STAGES.filter((x) => x !== s.status);

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: `/w/${id}/submissions`, label: "Submissions" }}
        title={`${name} for ${s.job.title}`}
        description={[s.job.client?.name, s.vendor ? `via ${s.vendor.name}` : null].filter(Boolean).join(" · ")}
        action={<StageBadge status={s.status} />}
      />
      <div className="flex flex-wrap gap-2">
        <Link className={buttonClass.secondary} href={`/w/${id}/candidates/${s.candidate.id}`}>
          Candidate
        </Link>
        <Link className={buttonClass.secondary} href={`/w/${id}/jobs/${s.job.id}`}>
          Job
        </Link>
      </div>
      <Card className="space-y-4">
        <Facts
          items={[
            ["Rate submitted", s.rate === null ? null : formatRate(s.rate, s.rate_unit)],
            ["Sent to the client", s.submitted_at ? formatWhen(s.submitted_at, ctx.timeZone) : "Not yet"],
            ["Next step", s.next_step],
          ]}
        />
        {s.notes ? <p className="text-sm break-words whitespace-pre-wrap text-slate-700">{s.notes}</p> : null}
        {ctx.write && !placed ? (
          <CrmForm action={moveSubmission} workspace={id} submit="Move" pendingText="Moving…" className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
            {hidden}
            <Field label="Move to stage" htmlFor="stage">
              <Select key={s.status} id="stage" name="status" defaultValue={s.status === "prospect" ? "submitted" : ""}>
                {s.status === "prospect" ? null : <option value="">Choose a stage</option>}
                {stages.map((x) => (
                  <option key={x} value={x}>
                    {SUBMISSION_STATUS_LABEL[x]}
                  </option>
                ))}
              </Select>
            </Field>
          </CrmForm>
        ) : null}
      </Card>
      {ctx.write ? (
        <Details summary="Edit rate, vendor and notes">
          <CrmForm action={updateTerms} workspace={id} submit="Save changes" className="space-y-4">
            {hidden}
            <div className="grid gap-4 sm:grid-cols-2">
              <RateFields label="Rate submitted" name="rate" value={s.rate} unit={s.rate_unit} prefix="submitted" />
              <CompanyInput name="vendor_name" label="Vendor" value={s.vendor?.name} companies={must(companies).map((c) => c.name as string)} hint="Leave empty when you submit to the client directly." />
              <Field label="Next step" htmlFor="next_step" className="sm:col-span-2">
                <Input id="next_step" name="next_step" defaultValue={s.next_step ?? ""} maxLength={300} />
              </Field>
              <Field label="Notes" htmlFor="notes" className="sm:col-span-2">
                <Textarea id="notes" name="notes" defaultValue={s.notes ?? ""} maxLength={5000} />
              </Field>
            </div>
            <p className="text-xs text-slate-500">{sent ? "The rate and vendor are fixed once the submission is sent." : "A new rate or vendor needs a new agreement from the candidate."}</p>
          </CrmForm>
        </Details>
      ) : null}

      <Card>
        <CardTitle>Before sending</CardTitle>
        {s.missing_checks.length ? (
          <div className="mb-4 text-sm">
            <p className="font-medium text-amber-800">Still missing</p>
            <ul className="mt-1 list-disc pl-5 text-slate-700">
              {s.missing_checks.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="mb-4 text-sm text-green-700">Every check is done.</p>
        )}
        <Facts
          items={[
            ["Right to represent", RTR_LABEL[s.rtr]],
            ["Candidate agreed on", s.candidate_agreed_on ? formatDay(s.candidate_agreed_on) : "Not yet"],
            [
              "Eligibility for this job",
              s.eligibility_confirmed_at ? `${s.eligibility_note} (${personName(ctx.team, s.eligibility_confirmed_by) ?? "former member"}, ${formatWhen(s.eligibility_confirmed_at, ctx.timeZone, false)})` : "Not confirmed",
            ],
          ]}
        />
        {ctx.write && !sent ? (
          <CrmForm key={`${s.rtr}${s.candidate_agreed_on}${s.eligibility_confirmed_at}`} action={setSubmissionChecks} workspace={id} submit="Save checks" className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            {hidden}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Right to represent" htmlFor="rtr">
                <Select id="rtr" name="rtr" defaultValue={s.rtr}>
                  {RTR_STATUSES.map((r) => (
                    <option key={r} value={r}>
                      {RTR_LABEL[r]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Candidate agreed to this job and rate on" htmlFor="agreed_on">
                <Input id="agreed_on" name="agreed_on" type="date" defaultValue={s.candidate_agreed_on ?? ""} />
              </Field>
            </div>
            <Field label="How you confirmed they may work in this job" htmlFor="note" hint="A visa type alone is not enough.">
              <Input id="note" name="note" defaultValue={s.eligibility_note ?? ""} maxLength={500} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="eligible" value="yes" defaultChecked={Boolean(s.eligibility_confirmed_at)} /> I confirmed that the candidate is eligible for this job
            </label>
          </CrmForm>
        ) : null}
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle>Interviews</CardTitle>
          {interviews.length ? (
            <ul className="divide-y divide-slate-100">
              {interviews.map((i) => (
                <li key={i.id} className="space-y-2 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{formatWhen(i.starts_at, ctx.timeZone)}</p>
                    <Badge tone={i.status === "scheduled" ? "blue" : i.status === "completed" ? "green" : "red"}>{INTERVIEW_STATUS_LABEL[i.status]}</Badge>
                  </div>
                  <p className="text-slate-600">{[INTERVIEW_KIND_LABEL[i.kind], i.interviewer ? `with ${i.interviewer}` : null].filter(Boolean).join(" ")}</p>
                  {i.notes ? <p className="break-words whitespace-pre-wrap text-slate-700">{i.notes}</p> : null}
                  {ctx.write ? (
                    <details>
                      <summary className="cursor-pointer text-indigo-700">Record the result</summary>
                      <CrmForm action={updateInterview} workspace={id} submit="Save result" className="mt-3 space-y-3">
                        <input type="hidden" name="$id" value={i.id} />
                        <Field label="Result" htmlFor={`result-${i.id}`}>
                          <Select key={i.status} id={`result-${i.id}`} name="status" defaultValue={i.status}>
                            {INTERVIEW_STATUSES.map((x) => (
                              <option key={x} value={x}>
                                {INTERVIEW_STATUS_LABEL[x]}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Feedback" htmlFor={`feedback-${i.id}`}>
                          <Textarea id={`feedback-${i.id}`} name="notes" defaultValue={i.notes ?? ""} maxLength={5000} />
                        </Field>
                      </CrmForm>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">{withClient ? "None yet." : "You can add interviews once this is sent to the client."}</p>
          )}
          {ctx.write && withClient ? (
            <CrmForm action={createInterview} workspace={id} submit="Add interview" pendingText="Adding…" reset className="mt-4 space-y-3 border-t border-slate-100 pt-4">
              {hidden}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Date and time" htmlFor="starts_at">
                  <Input id="starts_at" name="starts_at" type="datetime-local" />
                </Field>
                <Field label="Type" htmlFor="kind">
                  <Select id="kind" name="kind" defaultValue="video">
                    {INTERVIEW_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {INTERVIEW_KIND_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Interviewer" htmlFor="interviewer">
                <Input id="interviewer" name="interviewer" maxLength={200} />
              </Field>
            </CrmForm>
          ) : null}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardTitle>Offers</CardTitle>
            {offers.length ? (
              <ul className="divide-y divide-slate-100">
                {offers.map((o) => (
                  <li key={o.id} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{formatRate(o.rate, o.rate_unit)}</p>
                      <Badge tone={o.status === "accepted" ? "green" : o.status === "open" ? "amber" : "red"}>{OFFER_STATUS_LABEL[o.status]}</Badge>
                    </div>
                    <p className="text-slate-600">{[o.start_date ? `Starts ${formatDay(o.start_date)}` : null, o.respond_by ? `Answer by ${formatDay(o.respond_by)}` : null].filter(Boolean).join(" · ")}</p>
                    {o.notes ? <p className="break-words whitespace-pre-wrap text-slate-700">{o.notes}</p> : null}
                    {ctx.write && !placed && (o.status === "open" || o.status === "accepted") ? (
                      <div className="flex flex-wrap gap-2">
                        {(o.status === "open" ? (["accepted", "declined", "withdrawn"] as const) : (["withdrawn"] as const)).map((x) => (
                          <CrmForm key={x} action={decideOffer} workspace={id} submit={OFFER_STATUS_LABEL[x]} label={`Mark offer as ${x}`} variant={x === "accepted" ? "primary" : "secondary"} confirmText={x === "accepted" ? undefined : `Mark this offer as ${x}? You can add a new offer afterwards.`}>
                            <input type="hidden" name="$id" value={o.id} />
                            <input type="hidden" name="status" value={x} />
                          </CrmForm>
                        ))}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">{withClient ? "None yet." : "You can add an offer once this is sent to the client."}</p>
            )}
            {ctx.write && withClient && !liveOffer ? (
              <CrmForm action={createOffer} workspace={id} submit="Add offer" pendingText="Adding…" reset className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                {hidden}
                <RateFields label="Offered to the candidate" name="rate" prefix="offer" />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Start date" htmlFor="offer-start">
                    <Input id="offer-start" name="start_date" type="date" />
                  </Field>
                  <Field label="Answer by" htmlFor="respond_by">
                    <Input id="respond_by" name="respond_by" type="date" />
                  </Field>
                </div>
              </CrmForm>
            ) : null}
          </Card>
          {s.status === "accepted" ? (
            <Card>
              <CardTitle>Placement</CardTitle>
              {placements.map((p) => (
                <p key={p.id} className="mb-2 text-sm">
                  <Link href={`/w/${id}/placements`} className="font-medium hover:text-indigo-700">
                    {PLACEMENT_STATUS_LABEL[p.status]}
                  </Link>
                  , from {formatDay(p.start_date)}
                  {p.end_date ? ` to ${formatDay(p.end_date)}` : ""} · {ARRANGEMENT_LABEL[p.arrangement]}
                </p>
              ))}
              {ctx.write && !placed ? (
                <CrmForm action={createPlacement} workspace={id} submit="Create placement" className="space-y-3">
                  {hidden}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="First day" htmlFor="placement-start">
                      <Input id="placement-start" name="start_date" type="date" defaultValue={liveOffer?.start_date ?? ""} />
                    </Field>
                    <Field label="Planned last day" htmlFor="placement-end" hint="Leave empty if it is open.">
                      <Input id="placement-end" name="end_date" type="date" />
                    </Field>
                  </div>
                </CrmForm>
              ) : null}
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
