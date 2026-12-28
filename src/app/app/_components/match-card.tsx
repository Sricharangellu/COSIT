import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardTitle, Field, Input, Textarea, buttonClass, formatDate } from "@/components/ui";
import { MIN_JUDGED, PART_LABEL, understand, type Reason, type Score } from "@/lib/job-score";
import { JOB_STAGE_LABEL } from "@/lib/job-search";
import type { Job } from "@/lib/types";
import { saveRequirements } from "../search-actions";
import { ScoreBadge } from "./status";

export type SavedScore = { score: number | null; created_at: string; reasons: ({ part: string; why: string } & Partial<Reason>)[] };

/** How well a job fits and why. */
export function MatchCard({ match, saved, stage, timeZone }: { match: Score; saved: SavedScore | null; stage: Job["stage"]; timeZone: string }) {
  const decided = stage === "approved" || stage === "skipped";
  return (
    <Card>
      <CardTitle action={match.score === null ? <span className="text-sm text-slate-500">Not scored</span> : <ScoreBadge score={match.score} />}>Match</CardTitle>
      {match.warnings.length ? (
        <ul className="mb-4 space-y-1 rounded-md bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
          {match.warnings.map((w) => (
            <li key={w} className="wrap-anywhere">{w}</li>
          ))}
        </ul>
      ) : null}
      <dl className="divide-y divide-slate-100 text-sm">
        {match.parts.map((p) => (
          <div key={p.part} className="grid gap-x-4 py-2 first:pt-0 sm:grid-cols-[9rem_4.5rem_1fr]">
            <dt className="font-medium">{PART_LABEL[p.part]}</dt>
            <dd className="text-slate-600 tabular-nums">{p.points === null ? "Unknown" : `${p.points} of ${p.weight}`}</dd>
            <dd className="wrap-anywhere text-slate-600">{p.why}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-slate-500">
        {match.score === null
          ? `Only ${match.judged} of 100 points can be judged. A score needs ${MIN_JUDGED}.`
          : `Based on the ${match.judged} of 100 points that can be judged. Unknown parts are left out.`}{" "}
        Fixed rules, no AI. Fill in <Link href="/app/settings#looking-for" className="text-indigo-600 underline">what you look for</Link> and{" "}
        <Link href="/app/profile-facts" className="text-indigo-600 underline">your skills</Link>.
      </p>
      {decided && saved ? (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-indigo-700">
            When you chose {JOB_STAGE_LABEL[stage].toLowerCase()} on {formatDate(saved.created_at, false, timeZone)}: {saved.score === null ? "not scored" : saved.score}
          </summary>
          <ul className="mt-2 space-y-1 text-slate-600">
            {saved.reasons.map((r) => (
              <li key={`${r.part}-${r.why}`} className="wrap-anywhere">
                {r.part in PART_LABEL ? `${PART_LABEL[r.part as Reason["part"]]}, ${r.points ?? "unknown"}: ` : ""}
                {r.why}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}

/** What the posting asks for, read from its text and open to correction. */
export function RequirementsCard({ job }: { job: Job }) {
  const found = understand(job.description ?? "");
  const same = (a: string[], b: string[]) => a.join("|") === b.join("|");
  const onlyMentioned = found.basis === "mentioned" && same(found.required, job.skills);
  return (
    <Card>
      <CardTitle>What it asks for</CardTitle>
      <p className="mb-4 text-sm text-slate-600">
        {onlyMentioned
          ? "The description has no clear list of requirements, so these are skills it mentions. Please check them."
          : "Read from the description with word lists. Please check them against the posting."}
      </p>
      <ActionForm key={JSON.stringify([job.skills, job.preferred_skills, job.min_years])} action={saveRequirements} resetOnSuccess={false} className="space-y-4">
        <input type="hidden" name="id" value={job.id} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Required skills" htmlFor="need">
            <Textarea id="need" name="skills" defaultValue={job.skills.join(", ")} />
          </Field>
          <Field label="Preferred skills" htmlFor="nice">
            <Textarea id="nice" name="preferred_skills" defaultValue={job.preferred_skills.join(", ")} />
          </Field>
          <Field label="Years of experience" htmlFor="years">
            <Input id="years" name="min_years" inputMode="decimal" defaultValue={job.min_years ?? ""} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <SubmitButton>Save requirements</SubmitButton>
          {job.description ? (
            <button type="submit" name="$read" value="1" className={buttonClass.secondary}>
              Read the description again
            </button>
          ) : null}
        </div>
      </ActionForm>
    </Card>
  );
}
