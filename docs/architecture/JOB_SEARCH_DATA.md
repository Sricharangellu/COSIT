# Job search data dictionary

The tables behind the personal job search, from `supabase/migrations/20261227000000_job_search.sql` `20261228000000_job_intake.sql`
and `20261229000000_resume_files.sql`. The SQL is the source of truth. **Interview questions have no screen yet.** The history of a submission and its interviews
are on its own page. The others show only with `COSIT_JOB_SEARCH=on`. The rest comes in the later phases of [JOB_SEARCH_PHASE_A.md](../product/JOB_SEARCH_PHASE_A.md).

Every record has an unguessable `id`, except `job_events` (a running number) and `search_preferences` (one row per person). All are private to one
person, also when that person is in an organization.

```
job ─┬─ submission (application) ─┬─ resume version ── resume
     │                            └─ interview ── questions
     ├─ scores
     └─ history (also of its submissions)
person ─┬─ facts
        └─ preferences
```

## New tables

| Table | Column | Meaning |
| --- | --- | --- |
| `resumes` | `kind` | `master` (one per person), `role` (a variant), `job` (for one job) |
| | `target_role`, `job_id` | What a variant is for |
| | `reason` | Why a resume for one job is needed. Required for `job` |
| | `archived_at` | Hidden from choices. The master cannot be archived |
| `resume_versions` | `number` | 1, 2, 3… within a resume. Set by the database |
| | `based_on` | The version it was made from |
| | `change_note` | What changed. Required |
| | `content` | The text, for comparing and scoring |
| | `file_name`, `file_type`, `file_size`, `file_sha256` | The file's details and fingerprint, worked out by the database. All or none |
| `resume_files` | `data` | The file itself, PDF or Word, up to 1 MB. Apart, so that lists stay fast |
| `job_events` | | What changed, when and by whom: see [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md#history) |
| `profile_facts` | `kind`, `title`, `details`, `years` | A skill, job, project, degree, certificate or achievement |
| | `skills` | The skills this fact is evidence for |
| | `evidence` | Where it can be checked |
| | `origin` | `person` or `ai` |
| | `confirmed_at` | Empty: a suggestion only. Emptied again when the fact is edited |
| `search_preferences` | `roles`, `locations`, `work_modes`, `employment_types`, `min_pay` | Empty means "no preference given" |
| | `years_experience`, `levels` | What the person states about themselves, for the score |
| | `minutes_per_day`, `follow_up_days`, `weights` | Daily time budget, days until a follow-up (7 unless changed), weights for the score |
| `job_scores` | `score` | 0 to 100. Empty when too little is known |
| | `reasons`, `rules_version` | Why, and which version of the rules calculated it |
| `interview_questions` | `kind` | `technical`, `coding`, `system_design`, `ai_ml`, `llm`, `behavioral`, `other` |
| | `question`, `answer`, `asked` | `asked` is false for a prepared question and true if it came up |

## New columns

| Table | Columns |
| --- | --- |
| `jobs` | `stage`, `source`, `posted_on`, `salary_min`, `salary_max`, `salary_unit`, `preferred_skills`, `min_years`, `verified_on` |
| | `more_links`, `pay_note` | Other links to the same job, and the pay as the posting words it |
| | `employment_type` | Can be empty now: the posting does not say |
| `submissions` | `resume_version_id`, `resume_used_on`, `tailoring_notes`, `portal`, `confirmed_on`, `confirmation_ref`, `follow_up_on` |
| `interviews` | `round`, `preparation`, `feedback`, `improve` |
| `companies`, `contacts` | `verified_on` |

The date a job was discovered is its `created_at`.

## Rules the database enforces

- A resume version, a score and the history cannot be changed, not even through the API. A version can be deleted only if no application
  ever used it and no other version is based on it. Its number is not used again.
- Versions are added only through `add_resume_version()`, which looks at the file itself: PDF or Word without macros, 1 MB, 20 MB per person.
- A resume cannot be deleted, only archived. Deleting the account removes everything.
- A submission that was sent cannot be deleted, nor its job. Withdraw it instead. If it was marked as sent by mistake, set it back to
  "New opportunity" first. The history keeps both changes until the record is deleted.
- An application can point to another resume version later, for example to correct a mistake. The history keeps the old one.
- A suggestion from AI cannot be saved as already confirmed.
- `similar_jobs()` warns about the same link (without tracking codes) or a similar title at the same company. It never blocks.

## Dates of an application

- `submitted_at` is the day the person gives, saved as noon in their time zone, or the moment the status changed. Not in the future.
- `confirmed_on` is never before the date sent. Setting an application back to "New opportunity" empties both.
- The history shows when something was recorded in COSIT, which can be later than the day it happened.

## Export

`/app/export` sends one ZIP: a CSV per table, the resume files and a README. The list of tables is `EXPORT_TABLES` in `src/lib/export.ts`.
**Add every new personal table there.** It holds only the personal workspace, never the Gmail connection. It is written piece by piece, and
breaks off if anything fails, so a file that opens is complete. COSIT cannot import it.

## Limits

- History starts when the migration runs. Earlier changes are unknown.
- COSIT does not read the text inside a file. The person pastes it, for comparing and for suggestions.
- A wrong version that was recorded on an application stays until the account is deleted.
