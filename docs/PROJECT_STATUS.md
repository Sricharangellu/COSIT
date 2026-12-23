# Project status

As of **Dec 23, 2026**. Update this when a pull request merges, a release goes out or a plan changes. Details of open work
live in GitHub issues.

## Milestones

| | Milestone | Status | Where |
| --- | --- | --- | --- |
| M1 | Foundation: repository, CI, deployment | Completed | `main` |
| M2 | Accounts: sign up, log in, profile | Completed | `main` |
| M2b | Password reset | In progress | #16 |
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

"In progress" here means built and in review, not released.

## Live database

- History lists `20261221000000` and `20261221010000`. The schema matches them, plus the index `contacts_user_email_uniq`, which came
  from #9 and was applied by hand. The release removes it (#17).
- **Do not mark `20261222000000` as applied** because of that index. #9 and #15 use this version for different files.

## Next

1. Review #17 and merge it into the release (#15).
2. Check issue #3 by hand: choosing a dropdown value must not submit the form.
3. Close #9, which #15 replaces.
4. Release #15: back up, run `trial.sql`, run `apply.sql`, compare the schema, mark its versions as applied, merge, walk through live.
5. Bring #16 up to date with the release and test it with real email.

## Known problems and debt

- GitHub cannot protect `main` on the current plan for a private repository. Pull requests and green CI are a habit, not a lock.
- The browser tests took about 16 minutes in the CI run of #17.
- See also the known gaps in [EDD.md](EDD.md#known-gaps).

## Definition of done

A feature or milestone is **Completed** when all of these are true, and **Needs rework** as soon as one stops being true:

- its acceptance criteria are met, and someone used it in a browser;
- lint, types, unit, database and browser tests pass in CI;
- access was tested for another user, another workspace and a role without permission;
- no serious defect is open;
- the documents it affects are updated;
- it was reviewed, merged, and works on the live address.
