# Project status

As of **Dec 29, 2026**. Update this when a pull request merges, a release goes out or a plan changes. Details of open work
live in GitHub issues.

**COSIT is live for job seekers since Dec 29, 2026 (UTC)**, at `a024c3f` (#46). There are three accounts. What was checked:
[release page](../releases/2026-12-29-launch.md).

| On the live site | |
| --- | --- |
| Tried, works | Sign up, email confirmation, password reset, saving each kind of record, connecting Gmail |
| Works, but not well enough | Suggested contacts on live: automated senders, unclean names. Rebuilt in the code, not released |
| Not confirmed yet | Gmail "Sync now", which has not finished on any account; use on a phone, postponed by the owner |
| In the code, switched off | The company side (`COSIT_COMPANIES`) and the job search (`COSIT_JOB_SEARCH`) |

## Milestones

| | Milestone | Status | Where |
| --- | --- | --- | --- |
| M1 | Foundation: repository, CI, deployment | Completed | Live |
| M2 | Accounts: sign up, log in, profile | Completed | Live |
| M2b | Password reset | Completed | Live |
| M3 | Personal job search CRM | In progress | Live. Not checked on a phone yet |
| M4 | Read-only Gmail | Needs rework | Live. Connecting works; the suggestions are inaccurate and "Sync now" has not finished yet |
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

- It has the versions `20261221000000` to `20261226200000`, and its history lists them (checked Dec 29, 2026).
- Not on live yet: `20261226300000` (result of the last check for contacts in Gmail), `20261226400000` (saved filters) and `20261227000000` to `20261229000000` (job search).
- **One backup exists,** from Dec 29, 2026, restored successfully on the owner's Mac: [RUNBOOK.md](../engineering/RUNBOOK.md#back-up-and-restore).
  There are no regular backups yet, and no second place that keeps them.

## Next

The steps for the release at hand. The order after that is in [ROADMAP.md](ROADMAP.md).

1. The next release: monitoring and the fixes since the launch, with the Gmail suggestions and the date
   filter. Its database changes go first: [RUNBOOK.md](../engineering/RUNBOOK.md#release-a-change-to-monitoring).
2. Compare the rebuilt Gmail suggestions with the owner's inbox. Check "Sync now" and COSIT on a phone on live.
3. Move the Google consent screen out of "Testing". Until then, everyone must connect Gmail again every 7 days.
4. Connect the owner's domain, an email service and a support address. **Until then, do not invite others:** Supabase's
   built-in email is for testing, sends only a few messages an hour, and may refuse addresses outside the project's team. The three accounts on live were
   confirmed by email.
5. Test with an outside email address, then invite a few job seekers. Opening to everyone is decision 1 of the roadmap.
6. Release the job search: a new backup, a release script for its three database changes, those changes with the switch still off, then `COSIT_JOB_SEARCH=on`.

## What only #9 has

The launch went out without these. #9 stays open as the backlog for them, but never merge it: its migration clashes with those on live.

| Feature | On live |
| --- | --- |
| Bulk complete and delete for tasks, bulk delete for contacts | No |
| Drag and drop on the pipeline | No. The dropdown moves a submission |
| Contact export to CSV | Yes. The export of everything comes with M13 |
| Contact import on the personal pages | No. It exists in the workspace pages, which are switched off |
| One contact per email | Rejected: the app warns instead |

## Known problems and debt

- GitHub cannot protect `main` on the current plan for a private repository. Pull requests and green CI are a habit, not a lock.
- Dates on the workspace settings and team pages use the server's time zone, not the user's.
- See also the known gaps in [EDD.md](../architecture/EDD.md#known-gaps).

## Definition of done

A feature or milestone is **Completed** when all of these are true, and **Needs rework** as soon as one stops being true:

- its acceptance criteria are met, and someone used it in a browser;
- lint, types, unit, database and browser tests pass in CI;
- access was tested for another user, another workspace and a role without permission;
- no serious defect is open;
- the documents it affects are updated;
- it was reviewed, merged, and works on the live address.
