import Link from "next/link";
import type { Metadata } from "next";
import { Badge, Card, CardTitle, PageHeader } from "@/components/ui";
import { formatWhen } from "@/lib/crm";
import { INTERVIEW_KIND_LABEL, INTERVIEW_STATUS_LABEL, type Interview } from "@/lib/recruiting";
import { must, recruitingPage } from "../_crm/context";

export const metadata: Metadata = { title: "Interviews" };

type Row = Interview & { submission: { id: string; job: { title: string; client: { name: string } | null }; candidate: { contact: { full_name: string } } } };
const COLUMNS = "*, submission:submissions!inner(id, job:jobs!inner(title, client:companies(name)), candidate:candidates!inner(contact:contacts!inner(full_name)))";

export default async function InterviewsPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, ctx } = await recruitingPage((await params).id);
  const now = new Date().toISOString();
  const rows = () => supabase.from("interviews").select(COLUMNS).eq("workspace_id", ctx.ws);
  const [upcoming, waiting, done] = await Promise.all([
    rows().eq("status", "scheduled").gte("starts_at", now).order("starts_at").limit(200).returns<Row[]>(),
    rows().eq("status", "scheduled").lt("starts_at", now).order("starts_at").limit(200).returns<Row[]>(),
    rows().neq("status", "scheduled").order("starts_at", { ascending: false }).limit(20).returns<Row[]>(),
  ]);
  const list = (items: Row[], empty: string) =>
    items.length ? (
      <ul className="divide-y divide-slate-100">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
            <div className="min-w-0 flex-1 basis-56">
              <Link href={`/w/${ctx.ws}/submissions/${i.submission.id}`} className="font-medium hover:text-indigo-700">
                {i.submission.candidate.contact.full_name} for {i.submission.job.title}
              </Link>
              <p className="text-xs text-slate-500">
                {[formatWhen(i.starts_at, ctx.timeZone), INTERVIEW_KIND_LABEL[i.kind], i.submission.job.client?.name, i.interviewer ? `with ${i.interviewer}` : null].filter(Boolean).join(" · ")}
              </p>
            </div>
            <Badge tone={i.status === "scheduled" ? "blue" : i.status === "completed" ? "green" : "red"}>{INTERVIEW_STATUS_LABEL[i.status]}</Badge>
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-sm text-slate-500">{empty}</p>
    );

  return (
    <div className="space-y-6">
      <PageHeader title="Interviews" description="Add interviews on a submission." />
      <Card>
        <CardTitle>Upcoming</CardTitle>
        {list(must(upcoming), "Nothing is scheduled.")}
      </Card>
      {must(waiting).length ? (
        <Card>
          <CardTitle>Waiting for a result</CardTitle>
          {list(must(waiting), "")}
        </Card>
      ) : null}
      <Card>
        <CardTitle>Latest results</CardTitle>
        {list(must(done), "Results appear here.")}
      </Card>
    </div>
  );
}
