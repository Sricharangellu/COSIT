import { Badge, type BadgeTone } from "@/components/ui";
import { SUBMISSION_STATUS_LABEL, type SubmissionStatus } from "@/lib/domain";
import { bandOf, type Band } from "@/lib/job-score";
import { JOB_STAGE_LABEL, type JobStage } from "@/lib/job-search";

const tone: Record<SubmissionStatus, BadgeTone> = {
  prospect: "slate",
  submitted: "blue",
  screening: "indigo",
  interviewing: "indigo",
  offer: "amber",
  accepted: "green",
  rejected: "red",
  withdrawn: "slate",
};

export function StatusBadge({ status }: { status: SubmissionStatus }) {
  return <Badge tone={tone[status]}>{SUBMISSION_STATUS_LABEL[status]}</Badge>;
}

/** On every list of submissions: added on purpose although one through the same vendor existed. The job page also gives the number and the reason. */
export function ExceptionBadge({ of }: { of: { duplicate_reason: string | null } }) {
  return of.duplicate_reason ? <Badge tone="amber">Exception</Badge> : null;
}

const stageTone: Record<JobStage, BadgeTone> = { discovered: "slate", analyzing: "blue", qualified: "indigo", approved: "green", skipped: "slate" };

const bandTone: Record<Band, BadgeTone> = { Excellent: "green", Strong: "indigo", Possible: "amber", Low: "slate" };

export function ScoreBadge({ score }: { score: number }) {
  return <Badge tone={bandTone[bandOf(score)]}>{score} {bandOf(score)}</Badge>;
}

export function StageBadge({ stage }: { stage: JobStage }) {
  return <Badge tone={stageTone[stage]}>{JOB_STAGE_LABEL[stage]}</Badge>;
}
