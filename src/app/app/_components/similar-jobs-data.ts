import "server-only";
import type { requireUser } from "@/lib/auth";
import { JOB_STATUS_LABEL, type JobStatus } from "@/lib/domain";
import { must } from "@/lib/query";
import { statusLabel } from "@/lib/stages";
import type { Submission } from "@/lib/types";
import type { SimilarRecord } from "@/lib/validation";

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];
type Asked = { link: string | null; reference: string | null; title: string; company: string | null; description: string | null; location?: string | null };
type Match = { id: string; title: string; company: string | null; status: JobStatus; score: number; reasons: string[] };
type Known = { id: string; location: string | null; reference_id: string | null; submissions: (Pick<Submission, "status" | "pipeline_stage"> & { vendor: { name: string } | null })[] };

/** From this score on it is very likely the same job. The weights are at match_jobs() in the database. */
const STRONG = 80;

/** The jobs that may be the same as this one, the most likely first. Throws a ReadError: a check that failed is not "no match". */
export async function findSimilarJobs(supabase: Supabase, job: Asked, except?: string): Promise<SimilarRecord[]> {
  const matches = must<Match[]>(
    await supabase.rpc("match_jobs", {
      p_link: job.link, p_reference: job.reference, p_title: job.title, p_company: job.company, p_description: job.description, p_except: except ?? null,
    }),
  );
  if (!matches.length) return [];
  const known = must<Known[]>(
    await supabase
      .from("jobs")
      .select("id, location, reference_id, submissions(status, pipeline_stage, vendor:companies(name))")
      .in("id", matches.map((m) => m.id))
      .order("created_at", { referencedTable: "submissions" }),
  );
  return matches.map((m) => {
    const k = known.find((x) => x.id === m.id);
    const sameLink = m.reasons.includes("Same link");
    const elsewhere = job.location && k?.location && k.location.trim().toLowerCase() !== job.location.trim().toLowerCase();
    return {
      href: `/app/jobs/${m.id}`,
      label: [m.title, m.company, JOB_STATUS_LABEL[m.status]].filter(Boolean).join(" · "),
      reasons: m.reasons.map((r) => (r === "Same reference ID" && k?.reference_id ? `same reference ID (${k.reference_id})` : r[0].toLowerCase() + r.slice(1))),
      differs: elsewhere ? `Different location: ${k.location}` : undefined,
      lines: (k?.submissions ?? []).map((s) => `${s.vendor?.name ?? "Direct application"}: ${statusLabel(s.status, s)}`),
      strong: m.score >= STRONG,
      addLinkTo: job.link && !sameLink && !except ? m.id : undefined,
    };
  });
}
