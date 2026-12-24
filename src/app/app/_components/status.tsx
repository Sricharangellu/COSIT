import { Badge, type BadgeTone } from "@/components/ui";
import { SUBMISSION_STATUS_LABEL, type SubmissionStatus } from "@/lib/domain";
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

const stageTone: Record<JobStage, BadgeTone> = { discovered: "slate", analyzing: "blue", qualified: "indigo", approved: "green", skipped: "slate" };

export function StageBadge({ stage }: { stage: JobStage }) {
  return <Badge tone={stageTone[stage]}>{JOB_STAGE_LABEL[stage]}</Badge>;
}
