# Project status

As of **Dec 23, 2026**. Update this when a pull request merges, a release goes out or a plan changes. Details of open work
live in GitHub issues.

## Milestones

| | Milestone | Status | Where |
| --- | --- | --- | --- |
| M1 | Foundation: repository, CI, deployment | Completed | `main` |
| M2 | Accounts: sign up, log in, profile | Completed | `main` |
| M2b | Password reset | In progress | #21, in release #15. Replaces #16 |
| M3 | Personal job search CRM | Needs rework | On `main`; user test found issues #1 to #6, fixed in #8 |
| M4 | Read-only Gmail | Needs rework | On `main`; issue #5, fixed in #8 |
| M5 | Workspaces and roles | In progress | #10, in release #15 |
| M6 | Shared CRM | In progress | #11, in release #15 |
| M7 | Recruiting | In progress | #12, in release #15 |
| M8 | Finance | In progress | #13, in release #15 |
| M9 | Communication | Not started | |
| M10 | Billing | Not started | |
| M11 | WhatsApp Business | Not started | |
| M12 | AI | Not started | Design in #14 |
| M13 | Full job search: stages, resumes, scores, interviews | In progress | #24 to #27, and application details, history and export on top. See [JOB_SEARCH_PHASE_A.md](JOB_SEARCH_PHASE_A.md) |

"In progress" here means built and in review, not released.

Launch is to **job seekers first**. Staffing companies follow on the same platform.

## Live database

- History lists `20261221000000` and `20261221010000`. The schema matches them, plus the index `contacts_user_email_uniq`, which came
  from #9 and was applied by hand. The release removes it (#17).
- **Do not mark `20261222000000` as applied** because of that index. #9 and #15 use this version for different files.

## Next: Phase 1, launch to job seekers

1. Merge `feat/phase-1-launch` into the release (#15). It hides the company side and adds the support address.
2. The owner resets a password with real email, tries a dropdown by hand on a Mac, and approves [PRD.md](PRD.md).
3. Back up the live database and test restoring it.
4. Release #15: run `trial.sql`, run `apply.sql`, compare the schema, mark its versions as applied, merge, walk through live.
5. Connect the owner's domain and an email service. **Until then nobody outside the Supabase team can confirm an account.**
6. Test with an outside email address, invite a few job seekers, then open to everyone.
7. Close #16, which the release replaces, and the fixed issues.

## What only #9 has

The release goes out without these. #9 stays open as the backlog for them, but never merge it: its migration clashes with the release.

| Feature | In the release |
| --- | --- |
| Bulk complete and delete for tasks, bulk delete for contacts | No |
| Drag and drop on the pipeline | No. The dropdown moves a submission |
| Contact export to CSV | Yes. Merged to `dev` (#22), post-launch. The export of everything comes with M13 |
| Contact import on the personal pages | No. It exists in the workspace pages, which are hidden at launch |
| One contact per email | Rejected: the app warns instead |

## Known problems and debt

- GitHub cannot protect `main` on the current plan for a private repository. Pull requests and green CI are a habit, not a lock.
- Dates on the workspace settings and team pages use the server's time zone, not the user's.
- Nothing checks that `supabase/release/*.sql` still matches the migrations.
- See also the known gaps in [EDD.md](../architecture/EDD.md#known-gaps).

## Definition of done

A feature or milestone is **Completed** when all of these are true, and **Needs rework** as soon as one stops being true:

- its acceptance criteria are met, and someone used it in a browser;
- lint, types, unit, database and browser tests pass in CI;
- access was tested for another user, another workspace and a role without permission;
- no serious defect is open;
- the documents it affects are updated;
- it was reviewed, merged, and works on the live address.
