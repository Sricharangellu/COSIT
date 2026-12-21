import { Badge, type BadgeTone } from "@/components/ui";
import { SUBMISSION_STATUS_LABEL, type SubmissionStatus } from "@/lib/domain";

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
