# AI/ML job search CRM: Phase A, requirements and architecture

**Status: Dec 24, 2026. Phase B (tables, #24) Phase C (dashboard and Today page, #25) and Phase D (adding, importing and scoring jobs in #26, and resumes) are built, not merged and not live.** "Today" means the code on `release/workspaces-finance` (`4a8b0db`),
which is not live yet. Everything under "To build" is a proposal.

## Recommendation

**Extend COSIT's personal side (`/app`). Do not start a new system.** It already has accounts, private data per person, companies,
contacts, jobs, applications, tasks, an activity log, a pipeline and a read-only Gmail sync, with tests. What is missing is the part
before applying (discovery, qualification, scoring), resumes, interview preparation, history, and AI.

| | Spreadsheet or Airtable-style base | No-code CRM | Extend COSIT |
| --- | --- | --- | --- |
| Reliability | Weak: nothing stops an overwritten resume or a deleted application | Good, within its own rules | Strong: rules enforced and tested in the database |
| Cost | Free to low | Usually a subscription as needs grow | No new service needed for phases B to F |
| Upkeep | Easy, but formulas break quietly | Easy until a rule does not fit | Needs code changes, on a codebase you already maintain |
| Data portability | Excellent | Depends on the vendor | Your own Postgres database. Export of everything in one ZIP |
| Automation | Limited | Good, often paid | Full control, but each automation must be built |
| Main drawback | Would be a second place for the same data | The same, plus moving in and out | More work at the start |

## What exists and what is missing

| Module | Today | To build |
| --- | --- | --- |
| A. Dashboard | Active submissions, interview and offer rates, tasks, people to follow up | Discovered, qualified, awaiting action, replies, weekly trends |
| B. Job pipeline | Title, end client, location, work mode, description, link. Board from prospect to accepted | Source, salary, stages before applying, duplicate jobs, score with reasons |
| C. Resumes | Nothing | Everything |
| D. Applications | Status, route, recruiter, date sent, next step, notes | Resume version used, portal, confirmation, follow-up date, history |
| E. Companies, contacts | Complete, with duplicate warning and Gmail header sync | "Last verified" date |
| F. Interviews | A table with date, type, interviewer, status and notes, shown only on the hidden company side | Personal screens, round, questions, preparation, feedback |
| G. AI | Design document only, no provider | See "AI" below |

## Three problems in today's code to fix first

1. **History can be deleted.** Deleting a job deletes its applications too. To keep: a job with a sent application can be archived,
   not deleted. Deleting the whole account must still remove everything.
2. **Stage changes are not recorded.** Only the current status is stored, so weekly trends cannot be worked out.
3. **The interview rate is too low.** An application rejected after an interview no longer counts as having had one
   (`pipelineStats` in `src/lib/domain.ts`). Recorded stage changes fix this too. Past changes cannot be recovered.

## Main design decisions

**1. One board, two records.** COSIT keeps the job apart from each application, because two vendors can submit you to one job. Your
pipeline maps onto that without storing a stage twice:

| Your stage | Stored on | Value |
| --- | --- | --- |
| Discovered, Analyzing, Qualified, Approved | job, new `stage` | same names, plus `skipped` for jobs you pass on |
| Applied | application | `submitted` |
| Recruiter Screen | application | `screening` |
| Interview | application | `interviewing` |
| Offer | application | `offer`, then `accepted` |
| Rejected / Withdrawn | application | `rejected`, `withdrawn` |

Once a job has a sent application, the board shows the application's stage. With several, it shows the furthest one still active.

**2. Resume versions never change.** A resume is a named line (one master, variants per role, job-specific ones). Each version is a new
row with its own ID, number, file, fingerprint (SHA-256), change note and the version it came from. The database refuses to
change or delete a version. "Editing" always adds one. An application stores the version ID, the date used and the tailoring notes.

**3. Facts are separate from suggestions.** A fact (skill, project, employer, degree) has a source and the date **you** confirmed it. AI output
is stored as a suggestion with its evidence, and becomes a fact only when you confirm it. Your experience, location, pay,
education and work authorization stay empty until you enter them.

**4. The score is calculated by fixed rules, not by AI.** It compares the job's requirements with your confirmed facts and preferences.
Every point shows its reason. A missing detail, such as no salary in the posting, counts as "unknown", never as a mismatch.
Weights are settings.

**5. Duplicate jobs give a warning, not a block**, as contacts do today: same link after tracking codes are removed, or same company
and similar title.

## Architecture

| Part | Choice |
| --- | --- |
| Frontend and backend | The existing Next.js app: server-rendered pages, and server actions for changes. No separate public API |
| Database | The existing Supabase Postgres. New tables follow the rules in `DATABASE_SCHEMA.md` |
| Resume files | In the database, 1 MB per file and 20 MB per person. Changed in Phase D: Supabase Storage is not part of database backups, and its files would stay after an account is deleted |
| Sign-in and access | Unchanged: Supabase Auth, `requireUser()`, row-level security |
| Import and export | Paste a job, or import a CSV. Export of every table to CSV and the resume files, in one ZIP |
| Deployment | Vercel, as today. New features stay behind a server setting, like `COSIT_COMPANIES`, until you approve them |

**To build, tables (details in Phase B):** `resumes`, `resume_versions`, `profile_facts`, `search_preferences`, `job_scores`,
`stage_events`, `interview_questions`; new columns on `jobs`, `submissions` and `interviews`.

**Backup.** The files are in the database, so every backup of it includes them. Tested on Dec 24, 2026 with an invented file: after a
backup and restore it was identical. Database space depends on the Supabase plan, so check it before opening uploads to many people.

**Privacy.** Resumes are sensitive. The privacy page must mention them before anyone else can upload one.

## AI

Rules do duplicates, scoring, follow-up dates and the weekly numbers, so the CRM works without AI. AI is useful for reading a job
description, wording resume gaps, and interview preparation.

1. **First, no new account:** the CRM exports one job as a file, you run it through Claude Code, and import the answer. You confirm each
   suggestion. This is a manual step, not automation.
2. **Later, if the manual step proves useful:** a button in the app. It needs a paid API key and your approval.

`architecture/ai-architecture.md` still applies: AI saves nothing itself, never sees Gmail data, and never sees or guesses work authorization.
That document places AI after billing, so starting it earlier needs your decision.

## Daily routine

One **Today** page, built around a time budget that you set. Suggested order: replies and interviews, follow-ups due, jobs to approve,
applications to send, new jobs to add. It lists what fits and moves the rest to tomorrow. A summary at the end of the day shows what changed.

- Everything is worked out when you open the page. **Nothing runs in the background**, and no reminders are sent.
- Gmail sync shows new emails from saved contacts, from their headers only. It cannot tell what an email says.
- Jobs are pasted or imported. The app does not scrape job sites and does not apply for you.

## Order of work

| Phase | Result | Test that decides it |
| --- | --- | --- |
| B | Tables and rules, data dictionary | Another user sees nothing. A resume version cannot be changed. Sent applications cannot be deleted |
| C | Dashboard and Today page | Numbers match a known set of test records |
| D | Job intake, duplicates, score, resume versions | One job goes from pasted text to approved, with reasons |
| E | Application details, history, export | The exact resume version can be found from an application |
| F | Interview center, follow-ups | One interview goes from planned to feedback |
| G | AI by file | Planted false claims in a job description change nothing |
| H | Backup with files, restore test, user guide, daily procedure, test report | A restored copy matches, files included |

Development uses invented data. Real data goes in only after the live database is updated and backed up.

## Effect on the launch

The launch release (#15) stays as it is. This work goes on its own branches and has its own migrations, applied to live after the
release and only with your approval.

## Missing information

- Preferences: roles in order of priority, locations, work arrangement, pay, contract or full time, minutes per day. Needed in Phase D.

## Decided by the owner, Dec 24, 2026

- These features are for **all job seekers**.
- The master resume is **uploaded in the app** later, by each person. No existing file is imported.
