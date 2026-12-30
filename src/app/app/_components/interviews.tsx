import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Details, Field, Input, Select, Textarea, type BadgeTone } from "@/components/ui";
import type { SubmissionStatus } from "@/lib/domain";
import { INTERVIEW_RESULT_LABEL, localValue, noInterviewReason, showInterviewTime, type Interview, type InterviewStatus } from "@/lib/interviews";
import { INTERVIEW_KINDS, INTERVIEW_KIND_LABEL, INTERVIEW_STATUSES } from "@/lib/recruiting";
import { addInterview, updateInterview } from "../interview-actions";

const tone: Record<InterviewStatus, BadgeTone> = { scheduled: "blue", completed: "green", cancelled: "slate", no_show: "red" };

/** The interviews of one submission. Times are read and shown in `timeZone`, which the forms name. */
export function Interviews({ submission, interviews, timeZone }: { submission: { id: string; status: SubmissionStatus }; interviews: Interview[]; timeZone: string }) {
  const refused = noInterviewReason(submission.status);
  return (
    <div className="space-y-4 text-sm">
      {interviews.length ? (
        <ul className="divide-y divide-slate-100">
          {interviews.map((i) => (
            <li key={i.id} className="space-y-1 py-3 first:pt-0">
              <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                <time dateTime={i.starts_at}>{showInterviewTime(i.starts_at, timeZone)}</time>
                <Badge tone={tone[i.status]}>{INTERVIEW_RESULT_LABEL[i.status]}</Badge>
              </p>
              <p className="wrap-anywhere text-slate-600">{[INTERVIEW_KIND_LABEL[i.kind], i.round, i.interviewer ? `with ${i.interviewer}` : null].filter(Boolean).join(" · ")}</p>
              {i.notes ? <p className="wrap-anywhere whitespace-pre-wrap text-slate-700">{i.notes}</p> : null}
              <details>
                <summary className="w-fit cursor-pointer py-1 text-indigo-700">
                  Move or record the result<span className="sr-only"> of the interview on {showInterviewTime(i.starts_at, timeZone)}</span>
                </summary>
                <ActionForm action={updateInterview} requireChanges resetOnSuccess={false} successMessage="Saved. The status of the submission did not change." className="mt-3 space-y-4">
                  <input type="hidden" name="id" value={i.id} />
                  <input type="hidden" name="$version" value={i.updated_at} />
                  <InterviewFields value={i} timeZone={timeZone} />
                  <SubmitButton>Save interview</SubmitButton>
                </ActionForm>
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-slate-500">No interviews yet.</p>
      )}
      {refused ? (
        <p className="text-slate-600">{refused}</p>
      ) : (
        <Details plain summary="Add an interview">
          <ActionForm action={addInterview} className="space-y-4">
            <input type="hidden" name="submission_id" value={submission.id} />
            <InterviewFields timeZone={timeZone} />
            <SubmitButton>Add interview</SubmitButton>
          </ActionForm>
        </Details>
      )}
    </div>
  );
}

/** The keys: a saved value can change outside this form, see SubmissionFields. */
function InterviewFields({ value, timeZone }: { value?: Interview; timeZone: string }) {
  const p = `interview-${value?.id ?? "new"}`;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="$time_zone" value={timeZone} />
      <Field label="Date and time" htmlFor={`${p}-starts_at`} hint={`In your time zone, ${timeZone.replaceAll("_", " ")}.`}>
        <Input key={`${value?.starts_at} ${timeZone}`} id={`${p}-starts_at`} name="starts_at" type="datetime-local" required defaultValue={value ? localValue(value.starts_at, timeZone) : ""} />
      </Field>
      {value ? (
        <Field label="Result" htmlFor={`${p}-status`}>
          <Select key={value.status} id={`${p}-status`} name="status" defaultValue={value.status}>
            {INTERVIEW_STATUSES.map((s) => (
              <option key={s} value={s}>
                {INTERVIEW_RESULT_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <Field label="Kind" htmlFor={`${p}-kind`}>
        <Select key={value?.kind} id={`${p}-kind`} name="kind" defaultValue={value?.kind ?? "video"}>
          {INTERVIEW_KINDS.map((k) => (
            <option key={k} value={k}>
              {INTERVIEW_KIND_LABEL[k]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="With" htmlFor={`${p}-interviewer`}>
        <Input key={value?.interviewer} id={`${p}-interviewer`} name="interviewer" maxLength={200} defaultValue={value?.interviewer ?? ""} />
      </Field>
      <Field label="Round" htmlFor={`${p}-round`}>
        <Input key={value?.round} id={`${p}-round`} name="round" maxLength={80} placeholder="Second, technical" defaultValue={value?.round ?? ""} />
      </Field>
      <Field label="Interview notes" htmlFor={`${p}-notes`} className="sm:col-span-2">
        <Textarea key={value?.notes} id={`${p}-notes`} name="notes" maxLength={5000} defaultValue={value?.notes ?? ""} />
      </Field>
    </div>
  );
}
