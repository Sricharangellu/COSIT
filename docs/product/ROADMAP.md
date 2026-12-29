# COSIT roadmap

The way from today's code to [PRD.md](PRD.md) version 1.0. Compared with the code on Dec 29, 2026. Update this file when a requirement is met, a
decision is made or the order changes. What is live is in [PROJECT_STATUS.md](PROJECT_STATUS.md).

**The owner approved this order on Dec 29, 2026.** Each step still needs its own plan, and each merge and release its own yes.

## In short

- **Strong already:** jobs apart from submissions, several vendors per job, one submission per job and vendor in the database, private data per
  workspace.
- **Built, but switched off:** history of statuses, similar jobs, reading skills from a pasted description, resume versions, match scores and
  follow-up dates (`COSIT_JOB_SEARCH`). Releasing them meets a good part of phases 1, 2, 4 and 5, so it comes first.
- **Missing:** an override with a reason, a submission page, the ten stages, global search, combined filters, saved views, RTR expiry and
  vendor analytics.

## Where each acceptance criterion stands

**Yes** = met on live. **Off** = built, switched off. **Part** = some of it exists. **No** = not built.

| ID | State | What exists | What is missing | Phase |
| --- | --- | --- | --- | --- |
| AC-01 | Yes | Several submissions per job | | 1 |
| AC-02 | Yes | A company page lists the submissions through it | | 1 |
| AC-03 | Part | Own rate, RTR, status and notes. History of statuses: Off | Its own timeline for calls, RTR, interviews and notes | 1 |
| AC-04 | Part | The database refuses a second one for the same job and vendor | The check before saving | 1 |
| AC-05 | Part | A message without details | The existing submission, with "Open" and "Cancel" | 1 |
| AC-06 | Yes | Editing on the job page | | 1 |
| AC-07 | No | The database always refuses, also after a withdrawn one | Override with a reason, recorded in the history | 1 |
| AC-08 | No | Off: reads skills and years from a pasted description, but saves them without a review | Reading a link, and a review before saving | 2 |
| AC-09 | Yes | Add a job | | 2 |
| AC-10 | Off | Same link, or same company and similar title, with the reason | Reference ID, description, weights, submissions of the match | 1 |
| AC-11 | Part | Vendors are companies and recruiters are contacts, both with search and own pages | Archive, relationship status, address, similar vendors | 2 |
| AC-12 | Part | A menu on each card, usable by keyboard | Drag and drop | 2 |
| AC-13 | Yes | Vendor, rate and next step on each card | The other fields of section 6.3: recruiter, dates, alerts | 2 |
| AC-14 | No | Separate search on contacts and companies | One search in the header over everything | 3 |
| AC-15 | Part | Status or type on jobs and companies. Contacts have a date filter on `dev` | The other fields of section 7.2 | 3 |
| AC-16 | Part | Companies combine type and name | Combining every filter, chips, counts | 3 |
| AC-17 | No | | Saved views | 3 |
| AC-18 | No | The pipeline is a board only | A submission table that shares its filters with the board | 3 |
| AC-19 | Part | A job page with all its submissions | A page for one submission, reference ID, skills on live | 2 |
| AC-20 | Part | Tasks with due dates, in the user's time zone. Follow-up date: Off | RTR expiry date and alerts, rescheduling | 4 |
| AC-21 | Part | Counts and two rates on live. `dev` removes these rates, because they are wrong. Rates from the history and weekly trends: Off | Written formulas, results per vendor, response times, export | 4 |
| AC-22 | No | Submissions still waiting for an answer count as "no interview", on live and in the switched-off version | "Not known yet" shown apart, in every figure | 0 and 4 |
| AC-23 | Part | Off: a score with a reason for every part, and the skills found in the text of the resume | The matching lines, and how strong the evidence is | 5 |
| AC-24 | Yes | No AI is used. Off: a proposed fact counts only once confirmed | Keep it so when AI comes | 6 |
| AC-25 | Yes | Row-level security, proven by tests on every pull request | | always |
| AC-26 | Part | An audit log for organizations. In personal workspaces only deleted contacts and companies; statuses of jobs and submissions: Off | Rate, RTR, override, and deleted jobs and submissions in personal workspaces | 1 |
| AC-27 | Yes | Unit, database and browser tests in CI | Tests for each new requirement | always |
| AC-28 | Yes | Checks before each merge, trial scripts for the database | GitHub does not enforce it on this plan. Regular backups, see phase 0 | always |

## Order of work

### Phase 0: release what is ready

1. **A backup and one tested restore**, before the next database change on live. Done on Dec 29, 2026. Regular backups are still missing.
2. What is on `dev`: fixes, monitoring, the Gmail suggestions and the date filter. Database first, then the code.
3. The job search (`COSIT_JOB_SEARCH`), with its privacy text. Before the switch goes on: show the skills read from a description for review
   before saving (section 3.1), and leave submissions without an answer out of the rates (AC-22).

*Done when* these work on live and the switch is on.

### Phase 1: data integrity (P0)

1. **Job and vendor duplicates:** check before saving, show the existing submission with "Open" and "Cancel", and allow an override only with a
   reason. The database rule changes from "one ever" to "one active", and stays safe when two are saved at once.
2. **Timeline of a submission:** the events of section 5.4 that exist by then, with their time and who did it. Interviews and follow-ups join in phases 2 and 4. It extends `job_events` instead of adding a second history.
3. **Similar jobs:** reference ID and description, weights, and the submissions of the job found.

*Done when* AC-03 to AC-07, AC-10 and AC-26 are met.

### Phase 2: core workflows (P0, then P1)

1. **Submission page** with rate, RTR, interviews, follow-up and its timeline.
2. **Stages:** the ten of section 6.1, drag and drop next to the menu, and fuller cards.
3. **Quick add and link capture:** read what a public page offers, show it for review, save only after a yes.
4. **Vendors and recruiters:** archive, relationship status, similar vendors, and a recruiter who changes company keeps the history.

*Done when* AC-08, AC-11, AC-12 and AC-19 are met, and the cards show what section 6.3 lists.

### Phase 3: search (P1)

1. **Global search** in the header, grouped by kind, for the user's own records only.
2. **One filter model** for every list and the board: combined fields, chips, counts. The date filter is its first part.
3. **Submission table** with columns, sorting, pages, bulk actions and export.
4. **Saved views**, with a default for each page.

*Done when* AC-14 to AC-18 are met. **With this, the core release (P0 and P1) is complete.**

### Phase 4: tracking and analytics (P2)

RTR expiry and its alerts, follow-ups in one place, interviews, results per vendor with written formulas, export. *Done when* AC-20 to AC-22 are met.

### Phase 5: resume intelligence (P3)

Requirements next to the matching lines of the resume, with how strong the evidence is. *Done when* AC-23 is met.

### Phase 6: AI and expansion (P3, P4)

Search in plain language, summaries, drafts, calendar, browser extension, autofill. Needs a provider, a budget and the design in
[ai-architecture.md](../architecture/ai-architecture.md). *Done when* AC-24 is proven with AI switched on.

### Requirements without an acceptance criterion

The PRD asks for these too, and section 19 does not list them. They belong to the phase named here.

| PRD | Requirement | Today | Phase |
| --- | --- | --- | --- |
| 14 | A person deletes their own account | Only by writing to support. Designed for pull request 42 | 1 |
| 14 | How long data is kept | No rule, except for errors and Gmail suggestions | 1 |
| 14 | Export of everything a person recorded | Off. Contacts as CSV: live | 0 |
| 3.2 | Saving an unfinished job as a draft | Not built | 2 |
| 16 | Navigation and dashboard as described | A dashboard and seven pages. No own pages for submissions, recruiters and analytics | 2 to 4 |
| 10 | Choosing which notifications to get | No notifications | 4 |

## Decisions the owner has to make

| # | Question | Recommendation | Needed before |
| --- | --- | --- | --- |
| 1 | Section 19 asks for all 28 criteria before the first commercial release. Section 20 calls P2 and P3 later enhancements. The older plan in [PROJECT_STATUS.md](PROJECT_STATUS.md) opens COSIT to everyone even earlier | Invite a few people after phase 0, open to everyone after P0 and P1, and charge money only when all 28 are met | Inviting others |
| 2 | Several vendors for one job are normal in the PRD. `dev` asks "Save anyway" when a second one is marked as sent, and live warns afterwards, because clients may reject a candidate who arrives twice | Keep the question. It warns and never blocks | Phase 1 |
| 3 | The ten stages have no "Screening", which exists today, and "RTR Pending" and "RTR Signed" repeat the RTR field | Moving a card to an RTR stage also sets the RTR field, so that the two never differ. Keep "Screening" as its own status, shown under "Submitted", so that a recruiter's call never counts as an interview | Phase 2 |
| 4 | Changing the stages and their order for each user (section 6.2) | First the fixed ten, own stages later: analytics need to know what each stage means | Phase 2 |
| 5 | Reading links: many job sites forbid automatic reading or require a login | Read only public pages that allow it. Otherwise the user pastes the text. No way around logins or blocks | Phase 2 |
| 6 | Reminders by email need an email service and the owner's domain | First inside COSIT, email later | Phase 4 |
| 7 | AI costs money per use, and so far the rule is: no paid AI | Phases 1 to 5 with fixed rules. Decide on a provider and a budget before phase 6 | Phase 6 |
| 8 | An earlier decision puts AI after billing. The PRD has no phase for billing | Build billing between phases 3 and 6, and start charging when decision 1 allows it | Phase 6 |

## How to plan from this

1. Take the next unfinished step of the earliest open phase, unless the owner chooses another.
2. Name the PRD sections and acceptance criteria in the task, the plan and the pull request.
3. Reuse what is built or switched off before building something new.
4. When it is released, update the table above and [PROJECT_STATUS.md](PROJECT_STATUS.md).

The earlier plan of the job search, with its data model, is in [JOB_SEARCH_PHASE_A.md](JOB_SEARCH_PHASE_A.md). Where it differs from the PRD, the
PRD counts.
