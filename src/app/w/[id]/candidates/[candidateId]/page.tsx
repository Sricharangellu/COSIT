import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Badge, Card, CardTitle, Details, Field, Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { formatDay, formatWhen } from "@/lib/crm";
import { formatRate } from "@/lib/domain";
import { ARRANGEMENT_LABEL, CHECKS, canSkipCheck, type Candidate, type CandidateCheck, type OrgSubmission } from "@/lib/recruiting";
import { must, recruitingPage } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";
import { personName } from "../../_crm/parts";
import { approveCandidate, createSubmission, deleteCandidate, setCheck, updateCandidate } from "../../_recruiting/actions";
import { ApprovalBadge, CANDIDATE_COLUMNS, CandidateFields, Facts, SUBMISSION_COLUMNS, Skills, SubmissionList } from "../../_recruiting/parts";

export const metadata: Metadata = { title: "Candidate" };

export default async function CandidatePage({ params }: { params: Promise<{ id: string; candidateId: string }> }) {
  const { id, candidateId } = await params;
  const { supabase, ctx } = await recruitingPage(id);
  if (!z.uuid().safeParse(candidateId).success) notFound();
  const candidate = must(await supabase.from("candidates").select(CANDIDATE_COLUMNS).eq("workspace_id", id).eq("id", candidateId).maybeSingle<Candidate>());
  if (!candidate) notFound();
  const [checksRes, submissionsRes, companies, jobs] = await Promise.all([
    supabase.from("candidate_checks").select("*").eq("candidate_id", candidateId).returns<CandidateCheck[]>(),
    supabase.from("submissions").select(SUBMISSION_COLUMNS).eq("candidate_id", candidateId).order("created_at", { ascending: false }).limit(100).returns<OrgSubmission[]>(),
    ctx.write ? supabase.from("companies").select("name").eq("workspace_id", id).order("name").limit(500) : { data: [], error: null },
    ctx.write ? supabase.from("jobs").select("id, title, client:companies(name)").eq("workspace_id", id).eq("status", "open").order("created_at", { ascending: false }).limit(200).returns<{ id: string; title: string; client: { name: string } | null }[]>() : { data: [], error: null },
  ]);
  const checks = must(checksRes);
  const submissions = must(submissionsRes);
  const name = candidate.contact.full_name;
  const freeJobs = must(jobs).filter((j) => !submissions.some((s) => s.job.id === j.id));

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: `/w/${id}/candidates`, label: "Candidates" }}
        title={name}
        description={[candidate.contact.title, ARRANGEMENT_LABEL[candidate.arrangement]].filter(Boolean).join(" · ")}
        action={
          ctx.write && !submissions.length ? (
            <CrmForm action={deleteCandidate} workspace={id} submit="Delete" variant="danger" pendingText="Deleting…" label={`Delete candidate ${name}`} confirmText={`Delete the candidate details and checks of ${name}? The contact stays. This cannot be undone.`}>
              <input type="hidden" name="$id" value={candidateId} />
            </CrmForm>
          ) : null
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <ApprovalBadge candidate={candidate} />
        {candidate.status === "inactive" ? <Badge tone="red">Inactive</Badge> : null}
        <Link className={buttonClass.secondary} href={`/w/${id}/contacts/${candidate.contact_id}`}>
          Contact details, calls and tasks
        </Link>
      </div>
      <Card className="space-y-4">
        <Facts
          items={[
            ["Asks for", candidate.desired_rate === null ? null : formatRate(candidate.desired_rate, candidate.rate_unit)],
            ["Availability", candidate.availability],
            ["Location", candidate.location],
            ["Current employer", candidate.employer ? <Link href={`/w/${id}/companies/${candidate.employer.id}`} className="hover:text-indigo-700">{candidate.employer.name}</Link> : null],
            ["Work status they told you", candidate.work_status],
            ...(ctx.team.length > 1 ? [["Looked after by", personName(ctx.team, candidate.owner_id) ?? "Nobody"] as [string, string]] : []),
          ]}
        />
        <Skills skills={candidate.skills} />
        {candidate.notes ? <p className="text-sm break-words whitespace-pre-wrap text-slate-700">{candidate.notes}</p> : null}
      </Card>
      {ctx.write ? (
        <Details summary="Edit candidate">
          <CrmForm action={updateCandidate} workspace={id} submit="Save changes" className="space-y-4">
            <input type="hidden" name="$id" value={candidateId} />
            <CandidateFields value={candidate} companies={must(companies).map((c) => c.name as string)} team={ctx.team} person="existing" />
          </CrmForm>
        </Details>
      ) : null}

      <Card>
        <CardTitle>Checks before you represent them</CardTitle>
        <ul className="divide-y divide-slate-100">
          {CHECKS.map((k) => {
            const check = checks.find((c) => c.kind === k.kind);
            const missing = candidate.missing_checks.includes(k.label);
            // Verified before, but it does not count any more.
            const lapsed = check && missing;
            return (
              <li key={k.kind} className="space-y-2 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{k.label}</p>
                  <Badge tone={lapsed ? "red" : missing ? "amber" : check?.status === "verified" ? "green" : "slate"}>
                    {lapsed ? (check.status === "verified" ? "Expired" : "Now needed") : missing ? "Open" : check?.status === "verified" ? "Verified" : "Not required"}
                  </Badge>
                </div>
                {check ? (
                  <p className="break-words text-slate-600">
                    {check.evidence}
                    <span className="block text-xs text-slate-500">
                      {[
                        check.expires_on ? `Valid until ${formatDay(check.expires_on)}` : null,
                        `${personName(ctx.team, check.checked_by) ?? "Former member"}, ${formatWhen(check.checked_at, ctx.timeZone, false)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </p>
                ) : (
                  <p className="text-slate-500">{k.help}</p>
                )}
                {ctx.write ? (
                  <details>
                    <summary className="cursor-pointer text-indigo-700">
                      {check ? "Change" : "Record"}
                      <span className="sr-only"> {k.label}</span>
                    </summary>
                    <CrmForm action={setCheck} workspace={id} submit="Save check" className="mt-3 space-y-3">
                      <input type="hidden" name="$id" value={candidateId} />
                      <input type="hidden" name="kind" value={k.kind} />
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Result" htmlFor={`${k.kind}-status`}>
                          <Select id={`${k.kind}-status`} name="status" defaultValue={check?.status ?? "verified"}>
                            <option value="verified">Verified</option>
                            {canSkipCheck(k.kind, candidate.arrangement) ? <option value="not_required">Not required</option> : null}
                            {check ? <option value="needed">Open again</option> : null}
                          </Select>
                        </Field>
                        <Field label="Valid until" htmlFor={`${k.kind}-expires`} hint="Leave empty if it does not expire.">
                          <Input id={`${k.kind}-expires`} name="expires_on" type="date" defaultValue={check?.expires_on ?? ""} />
                        </Field>
                      </div>
                      <Field label="What you checked, or why it is not required" htmlFor={`${k.kind}-evidence`} hint="Do not write ID or document numbers here.">
                        <Input id={`${k.kind}-evidence`} name="evidence" defaultValue={check?.evidence} maxLength={500} />
                      </Field>
                    </CrmForm>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-sm">
          {candidate.approved_at ? (
            <p>
              Approved by {personName(ctx.team, candidate.approved_by) ?? "a former member"} on {formatWhen(candidate.approved_at, ctx.timeZone, false)}.
              {candidate.missing_checks.length ? " This does not count until the open checks are renewed." : ""}
            </p>
          ) : (
            <p className="text-slate-600">
              {candidate.missing_checks.length ? "Finish the open checks, then approve." : "Every check is done. Someone still has to approve."} You can only submit approved candidates.
            </p>
          )}
          {ctx.write && (candidate.approved_at || !candidate.missing_checks.length) ? (
            <CrmForm key={String(candidate.approved_at)} action={approveCandidate} workspace={id} submit={candidate.approved_at ? "Withdraw approval" : "Approve candidate"} variant={candidate.approved_at ? "secondary" : "primary"}>
              <input type="hidden" name="$id" value={candidateId} />
              <input type="hidden" name="approve" value={candidate.approved_at ? "no" : "yes"} />
            </CrmForm>
          ) : null}
        </div>
      </Card>

      <Card>
        <CardTitle>Submissions</CardTitle>
        <SubmissionList ws={id} submissions={submissions} show="job" empty="Not on any job yet." />
        {ctx.write && candidate.status === "active" ? (
          freeJobs.length ? (
            <CrmForm action={createSubmission} workspace={id} submit="Add to job" pendingText="Adding…" className="mt-4 space-y-3 border-t border-slate-100 pt-4">
              <input type="hidden" name="candidate_id" value={candidateId} />
              <Field label="Open job" htmlFor="job_id">
                <Select id="job_id" name="job_id" defaultValue="">
                  <option value="">Choose a job</option>
                  {freeJobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {[j.title, j.client?.name].filter(Boolean).join(", ")}
                    </option>
                  ))}
                </Select>
              </Field>
            </CrmForm>
          ) : (
            <p className="mt-4 text-sm text-slate-500">There are no other open jobs.</p>
          )
        ) : null}
      </Card>
    </div>
  );
}
