import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, Details, Field, Input, PageHeader, Select, Textarea, buttonClass, cn, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { RESUME_KIND_LABEL, type Resume, type ResumeVersion } from "@/lib/job-search";
import { getTimeZone } from "@/lib/request-timezone";
import { diffLines } from "@/lib/text-diff";
import { addResumeVersion, archiveResume, deleteResumeVersion, updateResume } from "../../resume-actions";
import { must } from "../../_components/search-data";
import { loadVersionOptions } from "../../_components/resume-data";

export const metadata: Metadata = { title: "Resume" };

type Version = Omit<ResumeVersion, "content"> & { used: { id: string; submitted_at: string | null; job: { id: string; title: string } }[] };
const COLUMNS = "id, resume_id, number, based_on, change_note, file_name, file_type, file_size, created_at, used:submissions(id, submitted_at, job:jobs(id, title))";

export default async function ResumePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { supabase } = await requireUser();
  if (!jobSearchEnabled()) redirect("/app");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const resume = must<(Resume & { job: { id: string; title: string } | null }) | null>(await supabase.from("resumes").select("*, job:jobs(id, title)").eq("id", id).maybeSingle());
  if (!resume) notFound();
  const [timeZone, options, sp, versionsRes] = await Promise.all([
    getTimeZone(),
    loadVersionOptions(supabase),
    searchParams,
    supabase.from("resume_versions").select(COLUMNS).eq("resume_id", id).order("number", { ascending: false }),
  ]);
  const versions = must<Version[]>(versionsRes);
  const labels = new Map(options.map((o) => [o.id, o.label]));
  const inside = (v: string | undefined) => (options.some((o) => o.id === v) ? v : undefined);
  const from = inside(sp.from);
  const to = inside(sp.to);
  const newest = versions[0];

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/resumes", label: "Resumes" }}
        title={resume.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={resume.kind === "master" ? "indigo" : "slate"}>{RESUME_KIND_LABEL[resume.kind]}</Badge>
            {resume.archived_at ? <Badge>Archived</Badge> : null}
            {resume.target_role ? <span>{resume.target_role}</span> : null}
            {resume.job ? <Link href={`/app/jobs/${resume.job.id}`} className="text-indigo-600 hover:underline">{resume.job.title}</Link> : null}
            {resume.reason ? <span className="wrap-anywhere">Why: {resume.reason}</span> : null}
          </span>
        }
        action={
          resume.kind === "master" ? null : (
            <ActionForm action={archiveResume} resetOnSuccess={false}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="archive" value={resume.archived_at ? "no" : "yes"} />
              <SubmitButton variant="secondary">{resume.archived_at ? "Use again" : "Archive"}</SubmitButton>
            </ActionForm>
          )
        }
      />
      <Card>
        <CardTitle>Versions ({versions.length})</CardTitle>
        {versions.length === 0 ? <p className="text-sm text-slate-500">Nothing yet. Add the first version below.</p> : null}
        <ul className="divide-y divide-slate-100">
          {versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1 basis-64 text-sm">
                <p className="text-base font-medium">
                  Version {v.number} <span className="text-sm font-normal text-slate-500">{formatDate(v.created_at, false, timeZone)}</span>
                </p>
                <p className="wrap-anywhere whitespace-pre-wrap text-slate-700">{v.change_note}</p>
                {v.based_on ? <p className="text-slate-500">Made from {labels.get(v.based_on) ?? "another version"}</p> : null}
                {v.used.length ? (
                  <p className="mt-1 text-slate-600">
                    Used for{" "}
                    {v.used.map((s, i) => (
                      <span key={s.id}>
                        {i ? ", " : ""}
                        <Link href={`/app/jobs/${s.job.id}`} className="text-indigo-600 hover:underline">{s.job.title}</Link>
                        {s.submitted_at ? "" : " (not sent)"}
                      </span>
                    ))}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {v.file_name ? (
                  <a href={`/app/resumes/file/${v.id}`} download className={buttonClass.secondary}>
                    Download<span className="sr-only"> version {v.number}</span> <span className="ml-1 text-xs font-normal text-slate-500">{v.file_type?.toUpperCase()}, {Math.max(1, Math.round((v.file_size ?? 0) / 1024))} KB</span>
                  </a>
                ) : (
                  <span className="text-xs text-slate-500">Text only</span>
                )}
                {v.used.length ? null : (
                  <details className="text-sm">
                    <summary aria-label={`Delete version ${v.number}`} className="cursor-pointer text-red-700">Delete</summary>
                    <ActionForm action={deleteResumeVersion} resetOnSuccess={false} className="mt-2">
                      <input type="hidden" name="id" value={v.id} />
                      <p className="mb-2 max-w-60 text-slate-600">Only for a mistake. This cannot be undone.</p>
                      <SubmitButton variant="danger" pendingText="Deleting…">Delete version {v.number}</SubmitButton>
                    </ActionForm>
                  </details>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardTitle>Add a version</CardTitle>
        <ActionForm action={addResumeVersion} className="space-y-4">
          <input type="hidden" name="id" value={id} />
          <Field label="File" htmlFor="file" hint="PDF or Word (.docx), up to 1 MB.">
            <Input id="file" name="file" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" />
          </Field>
          <Field label="Text" htmlFor="content" hint="Paste the text too. COSIT does not read the file, and needs the text to compare versions and to suggest a resume for a job.">
            <Textarea id="content" name="content" rows={8} />
          </Field>
          <Field label="What changed" htmlFor="change_note">
            <Input id="change_note" name="change_note" placeholder={newest ? "Shorter summary" : "First version"} required />
          </Field>
          <Field label="Made from" htmlFor="based_on">
            <Select key={newest?.id ?? "none"} id="based_on" name="based_on" defaultValue={newest?.id ?? ""}>
              <option value="">Nothing, it is new</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </Select>
          </Field>
          <SubmitButton pendingText="Uploading…">Add version</SubmitButton>
        </ActionForm>
      </Card>

      {options.length > 1 && versions.length ? (
        <Card>
          <div id="compare" className="scroll-mt-6">
            <CardTitle>Compare the text of two versions</CardTitle>
          </div>
          <form action={`/app/resumes/${id}#compare`} className="flex flex-wrap items-end gap-3">
            {(
              [
                ["from", "Before", from ?? newest.based_on ?? options.find((o) => o.id !== newest.id)?.id],
                ["to", "After", to ?? newest.id],
              ] as const
            ).map(([name, label, value]) => (
              <Field key={name} label={label} htmlFor={name} className="flex-1 basis-56">
                <Select id={name} name={name} defaultValue={value}>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </Select>
              </Field>
            ))}
            <button className={buttonClass.secondary}>Compare</button>
          </form>
          {from && to ? <Comparison supabase={supabase} from={from} to={to} /> : null}
        </Card>
      ) : null}

      <Details summary="Edit name and details">
        <ActionForm requireChanges action={updateResume} resetOnSuccess={false} className="space-y-4">
          <input type="hidden" name="id" value={id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="edit-name">
              <Input id="edit-name" name="name" defaultValue={resume.name} required />
            </Field>
            <Field label="Target role" htmlFor="edit-role">
              <Input id="edit-role" name="target_role" defaultValue={resume.target_role ?? ""} />
            </Field>
            {resume.kind === "job" ? (
              <Field label="Why this job needs its own resume" htmlFor="edit-reason" className="sm:col-span-2">
                <Input id="edit-reason" name="reason" defaultValue={resume.reason ?? ""} />
              </Field>
            ) : null}
          </div>
          <SubmitButton>Save details</SubmitButton>
        </ActionForm>
      </Details>
    </div>
  );
}

async function Comparison({ supabase, from, to }: { supabase: Awaited<ReturnType<typeof requireUser>>["supabase"]; from: string; to: string }) {
  const rows = must<{ id: string; content: string | null }[]>(await supabase.from("resume_versions").select("id, content").in("id", [from, to]));
  const text = (id: string) => rows.find((r) => r.id === id)?.content;
  const before = text(from);
  const after = text(to);
  if (!before || !after) return <p className="mt-4 text-sm text-slate-600">One of these versions has no text, only a file.</p>;
  const lines = diffLines(before, after);
  if (!lines) return <p className="mt-4 text-sm text-slate-600">These texts are too long and too different to compare.</p>;
  if (lines.every((l) => l.kind === "same")) return <p className="mt-4 text-sm text-slate-600">The text is the same.</p>;
  return (
    <div className="mt-4 max-h-96 overflow-y-auto rounded-md text-sm ring-1 ring-slate-200" tabIndex={0} role="region" aria-label="Differences">
      {lines.map((l, i) => (
        <p key={i} className={cn("px-3 py-0.5 whitespace-pre-wrap wrap-anywhere", l.kind === "added" && "bg-green-50 text-green-900", l.kind === "removed" && "bg-red-50 text-red-900 line-through")}>
          {l.kind === "same" ? null : <span className="sr-only">{l.kind === "added" ? "Added: " : "Removed: "}</span>}
          {l.text || " "}
        </p>
      ))}
    </div>
  );
}
