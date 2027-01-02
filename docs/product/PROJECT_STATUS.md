# Project status

As of **Dec 31, 2026**. Update this when a pull request merges, a release goes out or a plan changes. Details of open work
live in GitHub issues.

**COSIT is live for job seekers since Dec 29, 2026 (UTC)**, now at `1dfdf63` (#59). There are three accounts. What was checked:
[launch](../releases/2026-12-29-launch.md) and [the release after it](../releases/2026-12-29-monitoring-gmail.md).

| On the live site | |
| --- | --- |
| Tried, works | Sign up, email confirmation, password reset, saving each kind of record, connecting Gmail |
| Released, not confirmed yet | The rebuilt suggested contacts, with the owner's own mailbox |
| Not confirmed yet | Gmail "Sync now", which has not finished on any account; use on a phone, postponed by the owner |
| In the code, switched off | The company side (`COSIT_COMPANIES`) and the job search (`COSIT_JOB_SEARCH`) |

## Waiting for release

Built and merged into `dev` and `test`, **not live**. The database for tests has its changes, the live database does not. The documents call it "the draft". What it contains: "Unreleased" in [CHANGELOG.md](../../CHANGELOG.md). Which criteria it meets, and which only partly:
[ROADMAP.md](ROADMAP.md#where-each-acceptance-criterion-stands).

| Part | State |
| --- | --- |
| Data rules: one active submission per job and vendor, history, similar jobs | On `dev` since Dec 31, 2026 (#60) |
| Submission page, ten-column pipeline, submissions table, vendors, link reader, search, saved views | On `dev` since Dec 31, 2026 (#61, with #63). CI passed on the merged `dev` (`25e74f3`) |
| Clearer shared controls, and search and filters for the Gmail suggestions | On `dev` since Dec 31, 2026 (#62, #64) |
| Six database changes for both | Not applied to live. They go **before** the code: [plan](../releases/draft-submissions-table.md) |

The owner made the eight product decisions that this release needs on Dec 31, 2026. They are marked "Release of the draft" in [ROADMAP.md](ROADMAP.md#decisions-the-owner-has-to-make).

## Milestones

| | Milestone | Status | Where |
| --- | --- | --- | --- |
| M1 | Foundation: repository, CI, deployment | Completed | Live |
| M2 | Accounts: sign up, log in, profile | Completed | Live |
| M2b | Password reset | Completed | Live |
| M3 | Personal job search CRM | In progress | Live. Not checked on a phone yet |
| M4 | Read-only Gmail | Needs rework | Live. Connecting works. The suggestions were rebuilt and not compared with a real mailbox yet, and "Sync now" is not confirmed |
| M5 | Workspaces and roles | In progress | On `main`, switched off |
| M6 | Shared CRM | In progress | On `main`, switched off |
| M7 | Recruiting | In progress | On `main`, switched off |
| M8 | Finance | In progress | On `main`, switched off |
| M9 | Communication | Not started | |
| M10 | Billing | Not started | |
| M11 | WhatsApp Business | Not started | |
| M12 | AI | Not started | Design in [ai-architecture.md](../architecture/ai-architecture.md) |
| M13 | Full job search: stages, resumes, scores, interviews | In progress | On `main`, switched off. Its database changes are not on live. See [JOB_SEARCH_PHASE_A.md](JOB_SEARCH_PHASE_A.md) |

"In progress" here means built, but not everything in the definition of done below is true yet.

## Live database

- It has the versions `20261221000000` to `20261226400000`, and its history lists them.
- Not on live yet: `20261227000000` to `20261229000000` (job search) and `20261230000000` to `20261230200000` (submissions, vendors, search). Their release is
  [prepared, not done](../releases/draft-submissions-table.md).
- **Two backups exist,** both from Dec 29, 2026. The first was restored successfully on the owner's Mac: [RUNBOOK.md](../engineering/RUNBOOK.md#back-up-and-restore).
  There are no regular backups yet, and no second place that keeps them.

## Next

The steps for the release at hand. The order after that is in [ROADMAP.md](ROADMAP.md), which the owner changed on Jan 1, 2027: see
[Before the first invitations](ROADMAP.md#before-the-first-invitations).

1. The next release: the submissions table, vendors and search, with all six database changes. They go first:
   [plan](../releases/draft-submissions-table.md).
2. Compare the rebuilt Gmail suggestions with the owner's inbox. Check "Sync now" and COSIT on a phone on live.
3. Move the Google consent screen out of "Testing". Until then, everyone must connect Gmail again every 7 days.
4. Connect the owner's domain, an email service and a support address. **Until then, do not invite others:** Supabase's
   built-in email is for testing, sends only a few messages an hour, and may refuse addresses outside the project's team. The three accounts on live were
   confirmed by email.
5. Test with an outside email address. Inviting job seekers waits for the steps in
   [Before the first invitations](ROADMAP.md#before-the-first-invitations) (decided Jan 1, 2027).
6. Switch the job search on (`COSIT_JOB_SEARCH=on`). Its database changes come with step 1.

## What only #9 has

The launch went out without these. #9 stays open as the backlog for them, but never merge it: its migration clashes with those on live.

| Feature | On live |
| --- | --- |
| Bulk complete and delete for tasks, bulk delete for contacts | No |
| Drag and drop on the pipeline | No. The dropdown moves a submission. The draft has it for a mouse |
| Contact export to CSV | Yes. The export of everything comes with M13 |
| Contact import on the personal pages | No. It exists in the workspace pages, which are switched off |
| One contact per email | Rejected: the app warns instead |

## Known problems and debt

- `main` and `test` are not locked on GitHub yet, although a public repository can have that for free. Pull requests and green CI are a habit, not a lock.
- Dates on the workspace settings and team pages use the server's time zone, not the user's.
- See also the known gaps in [EDD.md](../architecture/EDD.md#known-gaps).

Known limits of the draft:

- Several submissions can be changed at once, up to 100, but only to four statuses or a follow-up date. Nothing like it exists for jobs.
- The date filter that Contacts remembers is not part of a saved view. The page says so while it is on.
- The choice of columns is part of the address and of a saved view. It is not remembered for a person, and only the submissions table has it.
- Search results say where the match is, without the text around it.
- In time zones where the clocks change at midnight, dates on Today and in the date filters of Contacts and "Suggested from Gmail" can be an hour early. The lists with
  filters are correct.
- "Active" on the dashboard and in the views leaves out Hired, while the rule of one active submission counts it. The owner chose this (decision 9).
- Archiving, and changing the relationship with a vendor, leave no entry in a history.
- Someone who pastes links to sites that never answer can keep others on the same server from reading links for a short time. No data is exposed, and
  pasting the text still works.
- Signed-in users still hold the database right `TRUNCATE` on eight older tables. The data API cannot use it. A later migration takes it away.

## Definition of done

A feature or milestone is **Completed** when all of these are true, and **Needs rework** as soon as one stops being true:

- its acceptance criteria are met, and someone used it in a browser;
- lint, types, unit, database and browser tests pass in CI;
- access was tested for another user, another workspace and a role without permission;
- no serious defect is open;
- the documents it affects are updated;
- it was reviewed, merged, and works on the live address.
