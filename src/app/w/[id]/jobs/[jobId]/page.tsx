import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Badge, Card, CardTitle, Details, PageHeader } from "@/components/ui";
import { EMPLOYMENT_TYPE_LABEL, JOB_STATUS_LABEL, WORK_MODE_LABEL } from "@/lib/domain";
import type { OrgJob, OrgSubmission } from "@/lib/recruiting";
import { must, recruitingPage } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";
import { createSubmission, saveJob } from "../../_recruiting/actions";
import { Facts, JobFields, SUBMISSION_COLUMNS, Skills, SubmissionList } from "../../_recruiting/parts";

export const metadata: Metadata = { title: "Job" };

type Match = { candidate_id: string; full_name: string; title: string | null; shared: string[]; approved: boolean };

export default async function JobPage({ params }: { params: Promise<{ id: string; jobId: string }> }) {
  const { id, jobId } = await params;
  const { supabase, ctx } = await recruitingPage(id);
  if (!z.uuid().safeParse(jobId).success) notFound();
  const job = must(await supabase.from("jobs").select("*, client:companies(id, name)").eq("workspace_id", id).eq("id", jobId).maybeSingle<OrgJob>());
  if (!job) notFound();
  const [submissions, matches, companies] = await Promise.all([
    supabase.from("submissions").select(SUBMISSION_COLUMNS).eq("job_id", jobId).order("created_at", { ascending: false }).limit(200).returns<OrgSubmission[]>(),
    supabase.rpc("match_candidates", { p_job: jobId }),
    ctx.write ? supabase.from("companies").select("name").eq("workspace_id", id).order("name").limit(500) : { data: [], error: null },
  ]);
  const matching = must(matches) as Match[];

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: `/w/${id}/jobs`, label: "Jobs" }} title={job.title} description={job.client?.name} action={<Badge tone={job.status === "open" ? "green" : "slate"}>{JOB_STATUS_LABEL[job.status]}</Badge>} />
      <Card className="space-y-4">
        <Facts
          items={[
            ["Client", job.client ? <Link href={`/w/${id}/companies/${job.client.id}`} className="hover:text-indigo-700">{job.client.name}</Link> : null],
            ["Type", job.employment_type && EMPLOYMENT_TYPE_LABEL[job.employment_type]],
            ["Where", [job.work_mode ? WORK_MODE_LABEL[job.work_mode] : null, job.location].filter(Boolean).join(", ")],
            ["Duration", job.duration],
            ["Openings", String(job.openings)],
          ]}
        />
        <Skills skills={job.skills} />
        {job.description ? <p className="text-sm break-words whitespace-pre-wrap text-slate-700">{job.description}</p> : null}
      </Card>
      {ctx.write ? (
        <Details summary="Edit job">
          <CrmForm action={saveJob} workspace={id} submit="Save changes" className="space-y-4">
            <input type="hidden" name="$id" value={jobId} />
            <JobFields value={job} companies={must(companies).map((c) => c.name as string)} />
          </CrmForm>
        </Details>
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle>Candidates on this job</CardTitle>
          <SubmissionList ws={id} submissions={must(submissions)} show="candidate" empty="Nobody yet. Add a match, or open a candidate and add them to this job." />
        </Card>
        <Card>
          <CardTitle>Matching candidates</CardTitle>
          {matching.length ? (
            <ul className="divide-y divide-slate-100">
              {matching.map((m) => (
                <li key={m.candidate_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                  <div className="min-w-0 flex-1 basis-40">
                    <Link href={`/w/${id}/candidates/${m.candidate_id}`} className="font-medium hover:text-indigo-700">
                      {m.full_name}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {m.shared.length} of {job.skills.length} skills: {m.shared.join(", ")}
                    </p>
                  </div>
                  {m.approved ? <Badge tone="green">Approved</Badge> : <Badge tone="amber">Not approved</Badge>}
                  {ctx.write && job.status === "open" ? (
                    <CrmForm action={createSubmission} workspace={id} submit="Add" variant="ghost" pendingText="Adding…" label={`Add ${m.full_name} to this job`}>
                      <input type="hidden" name="job_id" value={jobId} />
                      <input type="hidden" name="candidate_id" value={m.candidate_id} />
                    </CrmForm>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">{job.skills.length ? "No other active candidate shares a skill with this job." : "Add skills to this job to see who matches."}</p>
          )}
        </Card>
      </div>
    </div>
  );
}
