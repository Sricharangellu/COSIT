# COSIT roadmap

The way from today's code to [PRD.md](PRD.md) version 1.1. Compared with the code on Dec 31, 2026. Update this file when a requirement is met, a
decision is made or the order changes. What is live is in [PROJECT_STATUS.md](PROJECT_STATUS.md).

**The owner approved this order on Dec 29, 2026, and changed it on Jan 1, 2027** (PRD section 22): see [Before the first invitations](#before-the-first-invitations).
Each step still needs its own plan, and each merge and release its own yes.

## In short

- **Live:** jobs apart from submissions, several vendors per job, private data per workspace, fixes, monitoring and the Gmail suggestions.
- **Built as a draft, merged into `dev` and not live:** phases 1 to 3. It needs six database changes first:
  [release plan](../releases/draft-submissions-table.md).
- **Switched off** (`COSIT_JOB_SEARCH`): stages before applying, Today, CSV import, scores, resumes, the export of everything, and two rates.
- **Missing:** reminders, vendor analytics, written formulas, resume evidence, deleting one's own account.

## Where each acceptance criterion stands

**Live** = met on live. **Draft** = built and met in the draft, not live. **Part** = something is missing, also in the draft. **Off** = needs
`COSIT_JOB_SEARCH=on`. "Tests" names suites in `tests/e2e/` (browser) and `supabase/tests/` (SQL). They say what is covered, not that a run passed.

| ID | State | What exists | What is missing or limited | Tests | Phase |
| --- | --- | --- | --- | --- | --- |
| AC-01 | Live | Several submissions per job | | `records`, `submissions` | 1 |
| AC-02 | Live | A company page lists the submissions through it. Draft: also after its type changed, with the number of jobs | | `vendors` | 1 |
| AC-03 | Draft | Own rate, RTR with expiry, status, notes, interviews, tasks and a timeline for each submission | | `submission-page`, `submission_integrity_test.sql` | 1 |
| AC-04 | Draft | A check before saving, and the database refuses a second active one, also for two saves at once | | `submissions`, `scripts/test-db.sh` | 1 |
| AC-05 | Draft | The warning shows status, rate, date, RTR and recruiter, with "Open" and "Cancel". Across all jobs of a client: "Was I already submitted?" (PRD 22.5, [record 0005](../engineering/decisions/0005-was-i-already-submitted.md)) | | `submissions`, `submitted` | 1 |
| AC-06 | Live | Editing. Draft: on the submission's own page, and the job can never be changed | | `submission-page`, `submissions` | 1 |
| AC-07 | Draft | A reason of 3 to 500 characters, kept in the history. After a closed one: only a warning | | `submissions`, `submission_integrity_test.sql` | 1 |
| AC-08 | Draft | A public page or pasted text fills the form. Nothing is saved before "Save job" | Six sites are not read (decision 11). Off: reading the description of a saved job again fills the form in the same way | `capture`, unit tests in `src/lib/link-reader/` | 2 |
| AC-09 | Live | Add a job. Draft: a title is enough, and a new company can be typed | | `capture` | 2 |
| AC-10 | Draft | Link, reference ID, company, title and description, with weights, reasons, status and submissions of the match | | `capture`, `submission_integrity_test.sql` | 1 |
| AC-11 | Draft | Archive, relationship, address, similar vendors and contacts, lists with filters, a recruiter who changes vendor | | `vendors`, `submission_workflow_test.sql` | 2 |
| AC-12 | Draft | Ten columns, dragging with a mouse, and "Move" for touch and keyboard | Dragging by touch: "Move" does it instead | `board` | 2 |
| AC-13 | Live | Vendor, rate and next step. Draft: all fields of section 6.3 | | `board` | 2 |
| AC-14 | Draft | One search on every personal page over jobs, submissions, vendors, companies and contacts | A result says where the match is, without the text around it | `search`, `search_views_test.sql` | 3 |
| AC-15 | Draft | Every field of section 7.2 on submissions, and those that fit on jobs, companies and contacts | | `filters`, `vendors` | 3 |
| AC-16 | Draft | "And" between fields, "or" inside a list, chips, counts. The example of section 7.4 is a test | | `filters` | 3 |
| AC-17 | Draft | Save, rename, update, delete and a default, for submissions with the pipeline, jobs, vendors and contacts | The date filter that Contacts remembers is no part of a view. The page says so | `filters`, `vendors`, `views.test.ts`, `search_views_test.sql` | 3 |
| AC-18 | Draft | Table and board share the address, the filters, the views and the count | | `board`, `filters` | 3 |
| AC-19 | Draft | A page for each submission. The job page shows reference ID, pay, skills, description, all submissions, the day it was added and its history | The day it was added stands for the day it was found | `submission-page`, `records` | 2 |
| AC-20 | Part | Follow-up date, "Followed up", overdue marks, RTR warning 7 days before, views for both | Reminders outside the page, a mark for submissions without activity, a new date for a task, "followed up" as an entry of its own | `submission-page`, `alerts.test.ts` | 4 |
| AC-21 | Part | Counts that open their list. Off: two rates and weekly trends | Written formulas, results per vendor, response times, export | `board`, `job-search` | 4 |
| AC-22 | Draft | Off: both rates leave out what still waits or has no known result, and say how many | The same for vendor analytics, once they exist | `job-search.test.ts` | 4 |
| AC-23 | Part | Off: a score with a reason for every part, and the skills found in the text of the resume | The matching lines, and how strong the evidence is | `job-intake`, `job-score.test.ts` | 5 |
| AC-24 | Live | No AI is used. Off: a proposed fact counts only once confirmed | Keep it so when AI comes | `job_search_test.sql` | 6 |
| AC-25 | Live | Row-level security. Draft: the new tables, views and functions are tested as another person, an organization and signed out | | `rls_test.sql`, the three suites of the draft | always |
| AC-26 | Draft | Status, rate, RTR, vendor, recruiter, dates, exceptions and deletions, with the person | Archiving and changes of a relationship are not recorded. No personal page shows the list of deleted jobs, contacts and companies | `submission_integrity_test.sql`, `submission_workflow_test.sql` | 1 |
| AC-27 | Draft | Unit, database and browser tests in CI on every pull request, with suites for each part of the draft | Tests for each new requirement | | always |
| AC-28 | Part | Checks before each merge, trial scripts for the database | GitHub does not enforce the checks on this plan. Regular backups | | always |

### PRD sections that the draft touches

| PRD | State | What is missing |
| --- | --- | --- |
| 2 Records | Draft | Nothing known |
| 3 Job capture | Draft | "Draft" means a job saved with only a title. There is no separate list of drafts |
| 4 Vendors, recruiters | Draft | Nothing known |
| 5 Submissions | Part | A completed follow-up shows only as a new follow-up date in the timeline (5.4) |
| 6 Pipeline | Part | Own stages and their order (6.2, decision 4) |
| 7 Search, filters | Draft | The date filter of Contacts is no part of a view (7.5) |
| 8 Tables | Part | Columns to choose, several at once and row actions exist for submissions only. Resizing columns: left out |
| 9 Detail pages | Draft | Nothing known |
| 10 Follow-ups | Part | Notifications and their preferences, submissions without recent activity |
| 11 Analytics | Open | Everything per vendor. See AC-21 |
| 14 Privacy, security | Part | Deleting one's own account, a rule for how long data is kept. Off: export of everything |
| 16 Interface | Part | An Analytics page, and vendors' results on the dashboard. Resumes: Off |

## Order of work

### Before the first invitations

Decided by the owner on Jan 1, 2027 (PRD section 22). These steps come before any outside consultant is invited, in this order:

1. Make CI green again: an interview test broke when the year changed to 2027. Finish Trello card 33, so the migration history of the live
   database and the documents agree.
2. Setup and security: own domain and email service (card 5); Supabase Pro with daily backups and a monthly restore test (card 13);
   two-step sign-in on Supabase, Vercel, GitHub and Google (card 8); GitHub secret scanning and push protection; a stronger password rule
   and limits of COSIT's own on sign-in and sign-up; start Google's verification of the Gmail scope; deleting one's own account (card 15);
   deleting accounts after 18 months without a sign-in, with two warning emails first.
3. Priority one (PRD 22.4): jobs linked to the vendor who sent them, the Gmail add-on with "Add job to COSIT", and the page of job suggestions.
4. "Was I already submitted?", reminders outside the app, a calendar view, and the vendor relationship basics (PRD 22.5).
5. The privacy page matches the code (card 24) and describes the job search. Then switch the job search on.
6. Fix the open bugs of cards 23, 27, 28 and 31.
7. Lock `main` and `test` on GitHub, and apply live migrations through CI after the owner's yes.
8. Fold `ROADMAP.md`, `DEVELOPMENT_PLAN.md` and the engineering framework into `PRD.md`, `PROJECT_STATUS.md` and `DECISIONS.md`.
9. Invite 10 to 20 consultants and count the three success measures (PRD 22.3) every week.

### After the first invitations, before charging money

- Speed: the eight missing indexes and the load test (cards 18 and 31).
- Error reporting in the browser without personal data, and a private weekly count of the success measures.
- An outside security test and an accessibility audit (WCAG 2.2 AA).
- A deputy with emergency access, and a second person on the alerts.
- Pinned versions and checksums for the tools CI downloads (card 23), and AI connections kept away from real records.
- The features of PRD 22.6.

### The phone, once consultants use COSIT every week

Check every page on a phone, then make COSIT an installable web app with notifications. Native apps come only if that proves too little: they
need an API with versions, keys and limits, app store reviews and a second release process.

The phases below stay as the map of the acceptance criteria. Where their order differs from these lists, these lists count.

### Phase 0: release what is ready

1. **A backup and one tested restore.** Done on Dec 29, 2026. Regular backups are still missing.
2. Fixes, monitoring, the Gmail suggestions and the date filter. **Live since Dec 29, 2026.**
3. The job search (`COSIT_JOB_SEARCH`), with its privacy text. Its database changes go live with the draft; the switch is a decision of its own. Do not switch
   it on in the version that is live now: that one would show the new history entries with wrong words. Decision 13 is built. Leaving
   submissions without an answer out of the rates (AC-22) is built in the draft.

*Done when* these work on live and the switch is on.

### Phase 1: data integrity (P0). Draft

Duplicate check with a reason for exceptions, a timeline for each submission, similar jobs. *Done when* AC-03 to AC-07, AC-10 and AC-26 are live.

### Phase 2: core workflows (P0, then P1). Draft

Submission page, ten stages, link capture, vendors and recruiters. *Done when* AC-08, AC-11, AC-12 and AC-19 are met on live, and the cards show what section 6.3
lists.

### Phase 3: search (P1). Draft

Global search, one filter model, the submissions table, saved views. *Done when* AC-14 to AC-18 are met on live.
**With this, the core release (P0 and P1) is complete.**

### Phase 4: tracking and analytics (P2)

Built in the draft: RTR expiry with its warning, and interviews. Still to build: follow-ups in one place, reminders, results per vendor with written formulas,
export. *Done when* AC-20 to AC-22 are met.

### Phase 5: resume intelligence (P3)

Requirements next to the matching lines of the resume, with how strong the evidence is. *Done when* AC-23 is met.

### Phase 6: AI and expansion (P3, P4)

Search in plain language, summaries, drafts, calendar, browser extension, autofill. Needs a provider, a budget and the design in
[ai-architecture.md](../architecture/ai-architecture.md). *Done when* AC-24 is proven with AI switched on.

### Requirements without an acceptance criterion

The PRD asks for these too, and section 19 does not list them. They belong to the phase named here.

| PRD | Requirement | Today | Phase |
| --- | --- | --- | --- |
| 14 | A person deletes their own account | Only by writing to support. Designed in [ACCOUNT_SECURITY.md](../architecture/ACCOUNT_SECURITY.md) | 1 |
| 14 | How long data is kept | No rule, except for errors, Gmail suggestions and the times of link readings | 1 |
| 14 | Export of everything a person recorded | Off. Contacts as CSV: live. Jobs and submissions as CSV: draft | 0 |
| 10 | Choosing which notifications to get | No notifications | 4 |

## Decisions the owner has to make

Rows marked "Decided" are settled and stay here for their numbers. The others are open.

| # | Question | Recommendation | Needed before |
| --- | --- | --- | --- |
| 1 | Section 19 asks for all 28 criteria before the first commercial release. Section 20 calls P2 and P3 later enhancements. The older plan in [PROJECT_STATUS.md](PROJECT_STATUS.md) opens COSIT to everyone even earlier | Invite a few people after phase 0, open to everyone after P0 and P1, and charge money only when all 28 are met | Inviting others. **First invitations decided Jan 1, 2027:** after the steps in [Before the first invitations](#before-the-first-invitations). Opening to everyone and charging stay open |
| 2 | Several vendors for one job are normal in the PRD. COSIT asks when a second one is marked as sent, because clients may reject a candidate who arrives twice | Keep the question. It warns and never blocks. The draft is built this way | Release of the draft. **Decided Dec 31, 2026, as recommended** |
| 3 | The ten stages have no "Screening", which exists today, and "RTR Pending" and "RTR Signed" repeat the RTR field | Moving to an RTR stage also sets the RTR field, so that the two never differ. "Screening" stays a status of its own, shown under "Submitted". The draft is built this way | Release of the draft. **Decided Dec 31, 2026, as recommended** |
| 4 | Changing the stages and their order for each user (section 6.2) | First the fixed ten, own stages later: analytics need to know what each stage means | Release of the draft. **Decided Dec 31, 2026, as recommended** |
| 5 | Reading links: many job sites forbid automatic reading or require a login | Read only public pages that allow it. Otherwise the user pastes the text. No way around logins or blocks. The draft is built this way | Release of the draft. **Decided Dec 31, 2026, as recommended** |
| 6 | Reminders by email need an email service and the owner's domain | First inside COSIT, email later | Phase 4 |
| 7 | AI costs money per use, and so far the rule is: no paid AI | Phases 1 to 5 with fixed rules. Decide on a provider and a budget before phase 6 | Phase 6 |
| 8 | An earlier decision puts AI after billing. The PRD has no phase for billing | Build billing between phases 3 and 6, and start charging when decision 1 allows it | Phase 6 |
| 9 | What is an "active" submission? The rule of one per job and vendor counts everything but Rejected and Withdrawn, so also Hired. The view "Active" and the number on the dashboard leave out Hired too | Keep both: after a hire a second submission is still a mistake, and nothing is left to do | Release of the draft. **Decided Dec 31, 2026, as recommended** |
| 10 | The PRD names no values for the relationship with a vendor | Active, Preferred, Paused, Do not use, or not set. "Do not use" only warns | Release of the draft. **Decided Dec 31, 2026, as recommended** |
| 11 | Which sites are never read, whatever their rules for programs say? | LinkedIn, Indeed, Glassdoor, ZipRecruiter, Dice and Monster. A cautious start, not a reading of their terms | Release of the draft. **Decided Dec 31, 2026, as recommended** |
| 12 | The recruiter of a submission that was sent can only be archived, not deleted | Keep it: the record of who sent you stays complete. The name of someone who asks to be removed then stays until the account is deleted | Release of the draft. **Decided Dec 31, 2026, as recommended** |
| 13 | "Read the description again" on a job page replaces the saved skills and years at once. Section 3.1 asks for a review before saving | Show what was read and ask before saving. Built this way on Dec 31, 2026: reading only fills the form | Switching on the job search |

| 14 | Where the resume sent with each submission is kept: in the database (1 MB a file, 20 MB a person today) or as a Google Drive link | The database now, with the limit raised to about 50 MB a person. Drive later, keeping the exact version sent. A plain link loses the proof of what was sent | Switching on the job search |

## How to plan from this

1. Take the next unfinished step of the earliest open phase, unless the owner chooses another.
2. Name the PRD sections and acceptance criteria in the task, the plan and the pull request.
3. Reuse what is built or switched off before building something new.
4. When it is released, update the table above and [PROJECT_STATUS.md](PROJECT_STATUS.md).

The earlier plan of the job search, with its data model, is in [JOB_SEARCH_PHASE_A.md](JOB_SEARCH_PHASE_A.md). Where it differs from the PRD, the
PRD counts.
