import { ActionForm } from "@/components/action-form";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { SUBMISSION_STATUSES, SUBMISSION_STATUS_LABEL } from "@/lib/domain";
import type { Submission } from "@/lib/types";
import { setSubmissionStatus } from "../submission-actions";
import { DuplicateQuestion } from "./duplicate-question";

/** Changes the status of a submission, on its own page and on the page of its job. */
export function StatusMenu({ submission: s }: { submission: Pick<Submission, "id" | "status"> }) {
  return (
    <ActionForm action={setSubmissionStatus} resetOnSuccess={false} resetOnError>
      <input type="hidden" name="id" value={s.id} />
      <input type="hidden" name="$status_before" value={s.status} />
      <label htmlFor={`status-${s.id}`} className="sr-only">Change status</label>
      <AutoSubmitSelect key={s.status} id={`status-${s.id}`} name="status" defaultValue={s.status} className="w-36 py-1.5">
        {SUBMISSION_STATUSES.map((status) => (
          <option key={status} value={status}>
            {SUBMISSION_STATUS_LABEL[status]}
          </option>
        ))}
      </AutoSubmitSelect>
      <DuplicateQuestion />
      <noscript><button type="submit">Update</button></noscript>
    </ActionForm>
  );
}
