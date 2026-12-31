# DRAFT, not released: job search data, submissions table, vendors and search

**Nothing on this page has happened on live.** It is the plan. On release, rename the file to `<date>-submissions-table.md`, fill in the empty fields and delete
this line. Each step marked **yes** needs the owner's yes for that step.

| | |
| --- | --- |
| Pull request | _open: `test` into `main`_ |
| Commit | _open_ |
| Version before | `1dfdf63` ([Dec 29, 2026](2026-12-29-monitoring-gmail.md)) |
| Approved by | _open_ |
| Database versions | `20261227000000`, `20261228000000`, `20261229000000`, `20261230000000`, `20261230100000`, `20261230200000`, all in one transaction |
| Scripts | `supabase/release/submissions_trial.sql`, `submissions_apply.sql`, `submissions_check.sql` |
| Backup | _open: a new one, taken after the last change on live_ |
| Settings | No new one. `COSIT_JOB_SEARCH` and `COSIT_COMPANIES` stay off: switching one on is a decision of its own |

What changes for users is in [CHANGELOG.md](../../CHANGELOG.md): the submission page and table, filters and saved views, search over everything, adding a job from a link,
archiving vendors, and one **active** submission per job and vendor instead of one ever. Also clearer controls and more room on a phone (#62), and search, filters
and "restore" for the contacts suggested from Gmail (#64).

## Before the day

- **Done on Dec 31, 2026: the owner has answered** the decisions marked "Release of the draft" in [ROADMAP.md](../product/ROADMAP.md#decisions-the-owner-has-to-make): 2, 3, 4, 5, 9, 10, 11 and 12.
  Decision 9, which submission counts as active, is the hardest to change later.
- **Done on Dec 31, 2026:** `dev` was merged into `test` (#68, commit `cd71363`), and CI is green on it. If `test` changes again, CI has to be green on the new commit, and no other open pull request uses one of the six versions.
- **Done on Dec 31, 2026: the Supabase project for tests** has the change. All ten parts of `submissions_check.sql` match, and the last row says `RELEASED, all as expected`. Its
  list of migrations is empty, which the app does not use. For the next time: this project gets the change first, **before** `dev` is merged into `test`. Without it every page under `/app` of the test version fails after signing
  in, while `/api/health` still says ok. The last row of `submissions_check.sql` shows which state it is in:
  - `NOT RELEASED YET`: use the scripts for live.
  - `RELEASED`: nothing to do.
  - `STOP`: it has a part of the six, or something else differs. If it already has `20261227000000` to `20261229000000`, the scripts for live refuse it. Make a set with
    the other three: `node scripts/release-sql.mjs --skip=20261227000000,20261228000000,20261229000000 --to=/tmp/cosit-test-release` (needs Postgres on the computer). Run the
    `submissions_check.sql` of **that** set. If its last row says `NOT RELEASED YET`, use that set. If it says anything else, change nothing and find out what differs.
- The owner tries the test version, also on a phone: add a job from a link and from text, add a submission, move it on the pipeline, archive a vendor, search, filter and save
  a view, and open "Suggested from Gmail".

## Steps

Choose a quiet hour with about an hour free. Do steps 5 to 9 without a break.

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

For step 10, compare all files (`supabase/migrations/202612*.sql` instead of the shorter pattern shown there), look, then mark. Replace the reference:

```bash
npx supabase migration list --remote=abcdefghijklmnopqrst
npx supabase migration repair --remote=abcdefghijklmnopqrst --status applied 20261227000000 20261228000000 20261229000000 20261230000000 20261230100000 20261230200000
npx supabase migration list --remote=abcdefghijklmnopqrst
```

**When a script says something else, stop.** `STOPPED, nothing changed` gives the reason. `canceling statement due to lock timeout` or `deadlock detected` means that someone was using a
table: nothing changed, so wait a minute and run the same script again. `DIFFERENT` or `STOP` in the check: do not go on, and send the table, which holds no personal data. If
the connection breaks during step 5, do not run it again: run the check, whose last row says whether it was saved.

## While the script runs

It gives up when it waits 5 seconds for a table or works 60 seconds on one step. Meanwhile pages wait, and nothing is lost. On Postgres 17 on a Mac it took 0.1
seconds with 36 submissions and 2 seconds with 40,000. Live has a slower computer and few records.

## Between the database and the app (steps 5 to 8)

The old version keeps working on the new database: its own browser tests ran on it (below). **Aim for less than an hour, and do not leave it longer than a day.** Until step 8 is live, do not delete contacts:

| What happens in the old version | How bad |
| --- | --- |
| Deleting a contact who is the recruiter of a submission that was sent is refused, but the calls and notes that also belong to a company or a job **lose their link to the contact**. The entries stay there. The message says to archive the contact, and the old version has no button for that | **Real.** Every try does it, and only a change in the database can bring the link back |
| After a withdrawn or rejected submission, a second one through the same vendor can be saved, as in the new version. Reopening the first one then says only "Nothing was saved. Please try again" with a reference, and counts as an error for the hourly check | Harmless. Nothing is saved wrongly |
| A contact who changes company gets a note about it | Intended. The new version shows it too |

## Look at the live site

Only look, except with the existing TEST records if the owner agrees.

- `https://cosit-alpha-sandy.vercel.app/api/health` says `{"ok":true}`, and the newest run of Monitor on GitHub is green.
- Sign in. Open Submissions, one submission, Jobs, the pipeline, Vendors, a contact, and search for a known name with Cmd K.
- The number of submissions, jobs and contacts is the same as before.
- With a TEST record: change its follow-up date, see it in the timeline, and change it back.
- No new errors: the query in [RUNBOOK.md](../engineering/RUNBOOK.md#find-an-error).
- On a phone: the menu and the submissions table.

## Way back

- **Before step 5:** nothing to undo.
- **Between 5 and 8:** leave the database as it is. The old version works with it.
- **After 8, the code:** [Instant Rollback](../engineering/RUNBOOK.md#go-back-a-version) to `1dfdf63`, which has `/api/health`. The free plan goes back one deployment only, so a fix released after this one takes this way back away. The database stays. What people see then: archived vendors and contacts are back in the
  lists, the table, saved views and reasons for a second submission are not shown but kept, and the warning about deleting contacts above counts again. With `COSIT_JOB_SEARCH=on`, that version shows
  new kinds of history as "a deleted version", so switch it off as well.
- **The database cannot be undone by a script.** The two old indexes cannot come back once someone added a second submission after a withdrawn one. Repair with a new migration. The last resort is the
  backup, which loses everything saved after it, and bringing it back to live was never tried.

## Tried so far, on a Mac with invented records

| | Result |
| --- | --- |
| Trial, check, apply, check, apply again on Postgres 15.14, 17.12 and 18.4, with a role that is no superuser | Passed. The trial changes nothing, the result equals the migrations, and the second run is refused |
| Refused with a reason: another database, an earlier version missing, a part already there, two active submissions, an unexpected column | Passed, all five, trial and apply |
| A table in use for 9 seconds | Gave up after 5 seconds, nothing changed |
| Two people saving all the time while it ran | 567 of 567 saved, no error. The slowest read took 0.1 seconds |
| The 19 browser suites of the version on live (`1dfdf63`), on the new database | 17 passed unchanged, on Postgres 15. `records` cleans up by deleting jobs with sent submissions, which the database now refuses. `job-applications` tests the switched-off history. Both passed after adapting only these lines |

These run again with every `npm run test:db`, except the last three rows.

The project for tests has the change since Dec 31, 2026 (above). `submissions_check.sql`, run on live the same day, only reading, said `NOT RELEASED YET, as expected before the trial run`.

**Not recorded:** how the project for tests was changed, and the output of the trial on the copy of live (step 2). **Not tried:** the SQL editor of the live project and Postgres 16 outside CI. No saved rate or right to represent can stop the
release: no new rule applies to those columns. The only rule that a saved record could break is one active submission per job and vendor.
