# Dec 29, 2026: monitoring, Gmail suggestions and fixes

| | |
| --- | --- |
| Pull request | #59, `test` into `main`. `dev` came into `test` with #58 |
| Commit | `1dfdf63`, merged Dec 29, 2026, 22:03 UTC (4:03 PM in Chicago) |
| Version before | `a024c3f` ([launch](2026-12-29-launch.md)) |
| Approved by | The owner. It was merged with the owner's account |
| Database versions | `20261226100000` and `20261226200000` (`fixes_apply.sql`), `20261226300000` (`suggestions_apply.sql`), `20261226400000` (`filters_apply.sql`), before the code |
| Backup | Two on the owner's Mac from Dec 29: 19:14 and 21:12 UTC. The second is from before the merge |

What it contained, with the details in [CHANGELOG.md](../../CHANGELOG.md):

- Monitoring: a list of errors without personal data, `/api/health`, and an hourly check that makes GitHub email the owner (#52)
- "Suggested from Gmail" rebuilt to look for recruiters (#53, #54), and a date filter for it and for Contacts (#55)
- Change the password, and sign out other devices (#43)
- An exact privacy page (#44), and the fixes since the launch: old open forms, lost connections, deleting records, phone width (#52)
- Documents: PRD 1.0 and roadmap (#56), compliance (#39), account security (#42), backups (#57)

`COSIT_COMPANIES` and `COSIT_JOB_SEARCH` stayed off. The files of `20261227000000` to `20261229000000` are in this commit and were **not** applied to live.

## Checks

| Check | Result |
| --- | --- |
| Both new database changes on a restored copy of live | No errors (as noted in #59) |
| Six checks by the owner on the test version | All worked (as noted in #59) |
| CI on `main` at `1dfdf63` | Passed |
| Vercel for this commit | Completed Dec 29, 22:04 UTC |
| The hourly check | Passed Dec 29, 22:05 UTC and Dec 30, 02:40 UTC |
| The rebuilt suggestions with a real mailbox, "Sync now", a real phone | **Not tested** when it was merged. No result is recorded since |

## Way back

- **Code:** [Instant Rollback](../engineering/RUNBOOK.md#go-back-a-version) to `a024c3f`, possible only until the next release. That version has no `/api/health`, so
  pause the hourly check. The new tables can stay. Not tried on live.
- **Data:** the backup of 21:12 UTC. Bringing data back to live was never tried.
