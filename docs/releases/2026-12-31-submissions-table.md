# Dec 31, 2026: submissions table, vendors and search

**One step is still open, and it is the owner's:** [mark the six versions as applied](#still-open) in the migration history of the live database.

| | |
| --- | --- |
| Pull request | [#70](https://github.com/Sricharangellu/COSIT/pull/70), `test` into `main`. `dev` came into `test` with #68 (`cd71363`) |
| Commit | `9da8c59`, a merge commit of Dec 31, 2026, 23:34 UTC (5:34 PM in Chicago) |
| Version before | `1dfdf63` ([Dec 29, 2026](2026-12-29-monitoring-gmail.md)) |
| Approved by | The owner. It was merged with the owner's account |
| Database versions | `20261227000000`, `20261228000000`, `20261229000000`, `20261230000000`, `20261230100000`, `20261230200000`, all in one transaction, about 23:18 UTC (from the session notes of that day), some 16 minutes before the code |
| Scripts | `supabase/release/submissions_trial.sql`, `submissions_apply.sql`, `submissions_check.sql` |
| Backup | By hand on Dec 31, as noted in #78. **Not recorded:** the time, whether it was before the change, and a test restore of it |
| Settings | No new one. `COSIT_JOB_SEARCH` and `COSIT_COMPANIES` were to stay off (#70). Not looked up in Vercel |

What changes for users is in [CHANGELOG.md](../../CHANGELOG.md): the submission page and table, filters and saved views, search over everything, adding a job from a link,
archiving vendors, and one **active** submission per job and vendor instead of one ever. Also clearer controls and more room on a phone (#62), and search, filters
and "restore" for the contacts suggested from Gmail (#64).

## Checks

| Check | Result |
| --- | --- |
| The eight product decisions this release needed | Made by the owner on Dec 31: 2, 3, 4, 5, 9, 10, 11 and 12 in [ROADMAP.md](../product/ROADMAP.md#decisions-the-owner-has-to-make) |
| The Supabase project for tests | Has the change since Dec 31. `submissions_check.sql` said `RELEASED, all as expected` there. How it was changed is not recorded |
| CI on `test` at `cd71363` | Passed |
| Trial and change on live | `submissions_check.sql` said `NOT RELEASED YET, as expected before the trial run` (as noted in #69). Then the owner ran both on Dec 31: `TRIAL OK, nothing saved`, then `APPLIED`. The check afterwards said `RELEASED, all as expected` (as noted in #70) |
| CI on `main` at `9da8c59` | Passed, both jobs |
| Vercel for this commit | Completed Dec 31, 23:34 UTC |
| The hourly check | The first run after the release passed on Jan 1, 2027, 03:46 UTC ([run 9](https://github.com/Sricharangellu/COSIT/actions/runs/53084238664)). All seven runs up to Jan 2, 20:46 UTC passed, on `9da8c59` |
| The live site | The owner tried it on Dec 31 and found eight things to correct (as noted in #73, below) |
| The change on a restored copy of live (step 2) | The owner confirmed it with a "yes", as the session notes of that day say. **Nobody else saw the output** |
| The old version on the new database, on live (step 7) | **Not recorded.** It was still open in #70 when that was merged |
| Number of records before and after | **Not compared, as far as recorded.** The session notes hold one count from that day and do not say whether it is from before or after the change |
| The list of errors, a real phone, Safari, Firefox, a screen reader | **Not recorded** |

The hourly check asks only `/api/health`: the app answers, the database and the sign-in service answer, and errors are not above normal. It opens no page behind the
sign-in. GitHub starts it late or skips it: there were four hours between the release and the first run, and about nine between two later ones.

## Still open

**Step 10, the owner's, with a yes.** The six changes are in the live database, but they were applied by script, so its migration history does not list them. Looked up
on Jan 2, 2027, only reading: the history ends at `20261226400000`. Until they are marked, `supabase db push` would try to apply them again.

Follow [EDD.md](../architecture/EDD.md#mark-a-migration-as-applied), in a folder with the released commit `9da8c59` and with all its migrations. Compare all files
(`supabase/migrations/202612*.sql` instead of the shorter pattern shown there), look, then mark. Replace the reference:

```bash
npx supabase migration list --remote=abcdefghijklmnopqrst
npx supabase migration repair --remote=abcdefghijklmnopqrst --status applied 20261227000000 20261228000000 20261229000000 20261230000000 20261230100000 20261230200000
npx supabase migration list --remote=abcdefghijklmnopqrst
```

## Problems found afterwards

The owner's test of the live site on Dec 31 found eight things, among them overdue tasks missing on the dashboard and "Suggested from Gmail" failing when opened twice within a
minute. They are corrected on `dev` since Jan 2, 2027 (#73) and **not live yet**: "Unreleased" in [CHANGELOG.md](../../CHANGELOG.md).

## The steps, as planned

Kept for the next release with a database change. Steps 3 to 6 and 8 are confirmed above, step 9 in part, and step 10 is open.

| | Step | Who | Yes |
| --- | --- | --- | --- |
| 1 | Back up: `~/Backups/cosit/take-backup.sh`, then `~/Backups/cosit/test-restore.sh`. It must end with `RESTORE OK` | Owner | |
| 2 | Try the change on that copy, not on live. `R=/full/path/to/COSIT/supabase/release; COSIT_TRY="$R/submissions_trial.sql $R/submissions_apply.sql $R/submissions_check.sql" ~/Backups/cosit/test-restore.sh`. The path must have no spaces. Expect `TRIAL OK, nothing saved`, then `APPLIED`, then `RELEASED, all as expected` | Owner | |
| 3 | In Supabase, open the **live** project, SQL editor. Paste all of `submissions_check.sql` and run it. The last row must say `NOT RELEASED YET, as expected before the trial run` | Owner | |
| 4 | Paste all of `submissions_trial.sql` and run it. It must end with the **error** `TRIAL OK, nothing saved` and the number of records. Compare the numbers with what you know. The editor may warn about destructive statements: the script replaces two indexes and some rules, and deletes no record | Owner | **yes** |
| 5 | Paste all of `submissions_apply.sql` and run it. The result must say `APPLIED` | Owner | **yes** |
| 6 | Run `submissions_check.sql` again. The last row must say `RELEASED, all as expected` | Owner | |
| 7 | Open the site, which still has the old version: sign in, open Jobs, the pipeline and a contact | Owner | |
| 8 | Merge `test` into `main` with **a merge commit**, and wait until Vercel shows the deployment of that commit as Ready | Owner | **yes** |
| 9 | Look at the live site (below) | Owner | |
| 10 | Mark the six versions as applied: [EDD.md](../architecture/EDD.md#mark-a-migration-as-applied), in a folder with the released commit and with all its migrations | Owner | **yes** |
| 11 | Complete this page, `PROJECT_STATUS.md` and the heading in `CHANGELOG.md` | Claude | |

**When a script says something else, stop.** `STOPPED, nothing changed` gives the reason. `canceling statement due to lock timeout` or `deadlock detected` means that someone was using a
table: nothing changed, so wait a minute and run the same script again. `DIFFERENT` or `STOP` in the check: do not go on, and send the table, which holds no personal data. If
the connection breaks during step 5, do not run it again: run the check, whose last row says whether it was saved.

## While the script runs

It gives up when it waits 5 seconds for a table or works 60 seconds on one step. Meanwhile pages wait, and nothing is lost. How long it took on live is not recorded. On Postgres 17 on a Mac it took 0.1
seconds with 36 submissions and 2 seconds with 40,000. Live has a slower computer and few records.

## Between the database and the app (steps 5 to 8)

The old version works on the new database: its own browser tests ran on it (below). The plan was less than an hour, and no deleting of contacts until step 8. On live it took about
16 minutes, by the session notes. This counts again after a rollback of the code:

| What happens in the old version | How bad |
| --- | --- |
| Deleting a contact who is the recruiter of a submission that was sent is refused, but the calls and notes that also belong to a company or a job **lose their link to the contact**. The entries stay there. The message says to archive the contact, and the old version has no button for that | **Real.** Every try does it, and only a change in the database can bring the link back |
| After a withdrawn or rejected submission, a second one through the same vendor can be saved, as in the new version. Reopening the first one then says only "Nothing was saved. Please try again" with a reference, and counts as an error for the hourly check | Harmless. Nothing is saved wrongly |
| A contact who changes company gets a note about it | Intended. The new version shows it too |

## Look at the live site (step 9)

Only look, except with the existing TEST records if the owner agrees.

- `https://cosit-alpha-sandy.vercel.app/api/health` says `{"ok":true}`, and the newest run of Monitor on GitHub is green.
- Sign in. Open Submissions, one submission, Jobs, the pipeline, Vendors, a contact, and search for a known name with Cmd K.
- The number of submissions, jobs and contacts is the same as before.
- With a TEST record: change its follow-up date, see it in the timeline, and change it back.
- No new errors: the query in [RUNBOOK.md](../engineering/RUNBOOK.md#find-an-error).
- On a phone: the menu and the submissions table.

## Way back

- **The code:** [Instant Rollback](../engineering/RUNBOOK.md#go-back-a-version) to `1dfdf63`, which has `/api/health`. The free plan goes back one deployment only, so a fix released after this one takes this way back away. The database stays. What people see then: archived vendors and contacts are back in the
  lists, the table, saved views and reasons for a second submission are not shown but kept, and the warning about deleting contacts above counts again. With `COSIT_JOB_SEARCH=on`, that version shows
  new kinds of history as "a deleted version", so switch it off as well.
- **The database cannot be undone by a script.** The two old indexes cannot come back once someone added a second submission after a withdrawn one. Repair with a new migration. The last resort is the
  backup, which loses everything saved after it, and bringing it back to live was never tried.

## Tried before the release, on a Mac with invented records

| | Result |
| --- | --- |
| Trial, check, apply, check, apply again on Postgres 15.14, 17.12 and 18.4, with a role that is no superuser | Passed. The trial changes nothing, the result equals the migrations, and the second run is refused |
| Refused with a reason: another database, an earlier version missing, a part already there, two active submissions, an unexpected column | Passed, all five, trial and apply |
| A table in use for 9 seconds | Gave up after 5 seconds, nothing changed |
| Two people saving all the time while it ran | 567 of 567 saved, no error. The slowest read took 0.1 seconds |
| The 19 browser suites of the version on live (`1dfdf63`), on the new database | 17 passed unchanged, on Postgres 15. `records` cleans up by deleting jobs with sent submissions, which the database now refuses. `job-applications` tests the switched-off history. Both passed after adapting only these lines |

These run again with every `npm run test:db`, except the last three rows.
