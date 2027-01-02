# COSIT engineering design

How COSIT is built. It covers architecture, server interface, security, testing and deployment in one file. Tables are in
[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md), reasons in [DECISIONS.md](../decisions/DECISIONS.md), and the AI design, not built, in
[ai-architecture.md](ai-architecture.md). The README explains setup and the rules of each area.

## Stack

| Need | Choice |
| --- | --- |
| App and server | Next.js 16 App Router, React 19, TypeScript, Server Actions |
| Styling | Tailwind CSS 4 and our own components, see [DESIGN_SYSTEM.md](../engineering/DESIGN_SYSTEM.md) |
| Database and sign-in | Supabase: Postgres with row-level security, and Auth |
| Validation | Zod |
| Hosting | Vercel |
| Tests | Vitest, SQL tests on plain Postgres, Playwright |
| CI | GitHub Actions |

Not in use: ORM, cache, job queue, object storage, email provider, payment provider, analytics. Add one when a
feature needs it, and record the decision.

## Architecture

```
Browser ── Next.js on Vercel ── Supabase client with the user's session ── Postgres (row-level security, functions)
              │                                                             Supabase Auth
              ├── Gmail API (optional, read-only)
              └── A public job page (only when a person pastes its link)
```

- **Reads:** Server Components query Supabase as the signed-in user.
- **Writes:** Server Actions check the user, validate with Zod, then write. Rules that must never be skipped (approvals,
  placements, everything in finance) are database functions.
- **No service-role key** is used by the app.

| Path | Holds |
| --- | --- |
| `src/app/app` | Personal job search |
| `src/app/w/[id]` | Workspace pages: `_crm`, `_recruiting` and `_finance` hold their actions and shared parts |
| `src/app/auth` | Confirm, sign out and Google route handlers |
| `src/lib` | Access, validation and pure rules, with unit tests beside them |
| `src/components` | Shared interface parts |
| `supabase/migrations` | The schema. The source of truth for the database |
| `supabase/release` | The release's trial and apply scripts |

## Server interface

There is no public API. The browser calls Server Actions. Those behind forms return a `FormState` (`src/lib/validation.ts`): `ok`,
`error` or `fieldErrors`. Actions that delete or switch something do the same.

| File | Covers | Access check |
| --- | --- | --- |
| `src/app/(auth)/actions.ts` | Sign up, log in and reset a password | none: signed out. A new password needs the session from the emailed link |
| `src/app/app/{company,contact,job,submission,task,profile}-actions.ts` | Personal companies, contacts, jobs, submissions, tasks with activities, profile. What they share is in `_lib/action-helpers.ts`, which is not reachable from the browser | `requireUser()` |
| `src/app/app/{move,interview,view,filter,search,resume}-actions.ts` | Moving a submission to a stage, interviews, saved views, the date filter of Contacts, job import with skills and facts, resumes | `requireUser()` |
| `src/app/app/submissions/bulk-actions.ts` | One status or follow-up date for up to 100 submissions. Says for each one left out why | `requireUser()` |
| `src/app/app/search/actions.ts` | The search panel. Reads only | `requireUser()` |
| `src/app/app/jobs/new/capture-actions.ts` | Reads a job from a link or a text for the form. Saves nothing: see [Reading a job link](#reading-a-job-link) | `requireUser()`, and for links `take_link_read()` |
| `src/app/app/account-actions.ts` | Change the password, sign out other devices | `requireUser()`, and the current password for a new one |
| `src/app/app/gmail-actions.ts` | Gmail sync, suggestions (rules in `src/lib/recruiters.ts`), disconnect | `requireUser()` |
| `src/app/workspace-actions.ts` | Workspaces, invitations, members | `requireUser()`, then database functions |
| `src/app/w/[id]/_crm/actions.ts` | Shared contacts, companies, tasks, activities, import, merge | `open()`: `crm.write` |
| `src/app/w/[id]/_recruiting/actions.ts` | Candidates to placements | `recruiting.write` |
| `src/app/w/[id]/_finance/actions.ts` | Rates, hours, invoices, payments, splits | `finance.write` |

Route handlers: `/auth/confirm`, `/auth/signout`, `/auth/google/start`, and `/auth/google/callback`, which saves the Gmail connection.
`/app/contacts/export` downloads the personal contacts as CSV, `/app/submissions/export` and `/app/jobs/export` what the address of the page finds. `/api/health` tells everyone whether COSIT works, without details.

Database errors become messages by code: `23505` duplicate, `23503` missing link, `42501` not allowed, `P0001` a message
written for the user.

Supabase returns errors instead of throwing them. Pages read through `must()` or `maybe()` (`src/lib/query.ts`), which show the error page when a
read fails. ESLint refuses a database call whose error is ignored. `tests/e2e/failures.mjs` refuses every read of the personal pages in turn.

**Saves that need an answer.** An action can return a question instead of saving: `conflict` for a second submission through the same vendor, `similar`
for a job, vendor or contact that may exist already, `confirm` for an important move. The form sends the answer with the next try. Forms of a submission also
send the state they showed. If it was changed elsewhere meanwhile, nothing is saved and the person is told.

## Lists, filters and search

The address holds the state of a list: one parameter for each filter, and `q`, `sort`, `page`, `columns` and `view`.

| File in `src/lib` | Does |
| --- | --- |
| `list-defs.ts` | Says for submissions, jobs, companies and contacts what can be filtered, sorted and shown |
| `filters.ts` | Reads and writes the address, and the words on the chips. At most 20 conditions. What it does not know it leaves out, and the page says so |
| `filter-query.ts` | Turns the state into a database query, with days in the person's time zone |
| `views.ts` | Ready-made views, only for submissions, and the limit of 50 own ones |

Table, board and CSV file use the same state, on the flat views of [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). A saved view is that part of the
address under a name.

The search panel asks `search_all()` through a server action, so its words are in no address. The page `/app/search?q=…` and the searches and filters of the lists do
have them there, and a hosting provider can log addresses.

## Reading a job link

`src/lib/link-reader/` opens a page that a person names, from COSIT's server. That server could reach what the person cannot, so:

- `address.ts` accepts only `https`, the usual port and public names. It never opens LinkedIn, Indeed, Glassdoor, ZipRecruiter, Dice and Monster.
- `fetch-page.ts` checks what the name resolves to, connects to exactly that address, and checks every redirect again (at most 3). It stops after
  8 seconds or 1.5 MB, reads only HTML and never follows a page to a login. Each server reads two pages at once at most.
- `robots.ts` obeys the site's robots.txt.
- `posting.ts` finds the job in the page or the text with fixed rules, no AI.
- The request says `COSIT-LinkReader/1.0` with COSIT's address, and nothing about the person. The link is not logged. The person sees one of a few
  messages, never the technical reason.
- `take_link_read()` allows 20 links an hour and 100 a day for each person.

There is no setting for it. Browser tests use invented pages (`tests/e2e/fake-postings.mjs`).

## Security

1. `src/proxy.ts` refreshes the session and redirects signed-out visitors. It is a convenience, not a boundary.
2. `requireUser()` or `requireWorkspace(id)` runs first in every signed-in page and action. A workspace id from the browser proves nothing.
   `COSIT_COMPANIES` hides the workspace pages at launch, in `src/proxy.ts` and `src/app/workspace-actions.ts`. It is not a boundary either.
3. Row-level security is the boundary. Policies use `workspaces_with('<permission>')`; profiles and Gmail connections belong to one person.
4. Links between records are composite keys that include the workspace, so they cannot cross it.
5. `anon` has no table access. New functions are revoked from `public` and `anon`. Two exceptions: `record_error()` stores places and codes from fixed
   lists only, with a limit per hour, and `health()` answers yes or no.
6. Gmail refresh tokens are encrypted by the app with `GMAIL_TOKEN_KEY`. Only a hash of an invitation secret is stored.
7. Secrets live in `.env.local` and Vercel. Only public values start with `NEXT_PUBLIC_`.
8. `src/proxy.ts` gives every page a content security policy with a new code. Scripts without that code do not run, so all pages are made per request.
9. Log problems with `logError()` (`src/lib/log.ts`) only. It writes place, code and a reference, never what someone typed,
   to the log and to `app_errors`. `src/instrumentation.ts` does the same for errors that nothing handled. New places and pages go into `record_error()`.
10. `src/lib/settings.ts` stops a production build with missing or wrong settings. `COSIT_ENV=test` shows a "Test version" banner.

## Testing

| Layer | Command | Proves |
| --- | --- | --- |
| Static | `npm run lint`, `npm run typecheck` | Style and types |
| Unit | `npm test` | Pure rules in `src/lib` |
| Database | `npm run test:db` | Migrations apply, old records survive, access rules and money rules hold |
| Backup | `npm run test:backup` | A copy is complete, encrypted and can be brought back. [What it needs](../engineering/RUNBOOK.md#test-the-backup-scripts) |
| Browser | `npm run build:test && npm run test:e2e` | The journeys of a job seeker and of a workspace, failures, a phone, and what another person can reach |

CI runs all five on every pull request. Add a test at the lowest layer that can catch the problem. A bug fix starts with a test
that fails.

**Run `build` and `typecheck` one after the other**, as CI does. The build rewrites `.next/types` while the type check reads it, so
together they can fail with "Cannot find module './routes.js'". The browser suites also run one at a time: they share the ports 3111 and
3112, which are set only in the `build:test` command. `npm run test:e2e` runs every suite in `tests/e2e/`, goes on after a failure and ends with
a summary. `npm run test:e2e -- launch crm` runs only those.

Every suite runs on a database with all migrations, also where the job search is switched off: a release changes the database first.

**Browser tests on a Mac:** `npm ci && npx playwright install chromium`, then download the PostgREST version
named in `.github/workflows/ci.yml` and set `POSTGREST` to its path. It needs `libpq` (`brew install libpq`).

`supabase/tests/stub_auth.sql` gives new tables the few rights that live Supabase gives them, so a forgotten grant fails in these tests.

A fresh database is not the live one. When live has something the migrations do not, add it to the upgrade test
(`supabase/tests/crm_upgrade_before.sql` is an example).

## Deployment

1. Allow `https://<your-domain>/auth/confirm**` and `https://<your-domain>/reset-password` as redirect addresses in Supabase, or
   invited people lose their invitation when they confirm their email and reset links lead to the home page.
2. Merge into `dev`, then `test`, then `main`, each through a pull request with green CI. Vercel builds previews and deploys `main`. The last
   merge must be a merge commit from `test`, or Vercel skips the build.
3. Apply database changes **before** the code that needs them, with the owner's approval. Take a backup first.
4. SQL run by hand, including `supabase/release/apply.sql`, does not update Supabase's migration history. Afterwards, compare the
   schema and [mark the versions as applied](#mark-a-migration-as-applied).
5. Walk through the changed journey on the live address, and write the page in `docs/releases/`.

**Rollback:** see [RUNBOOK.md](../engineering/RUNBOOK.md#go-back-a-version). Database rollback is described for each area in the README; for
`20261224000000_workspace_crm.sql` it means restoring a backup.

### Mark a migration as applied

Only after its SQL ran on that database without an error, and with the owner's yes. The commands work on the files of the folder they are run
in, so use a new folder with exactly the files that were released, not the folder you work in. For a database change that goes before
its code, that is the commit on `test` whose SQL was run, not `main`.

1. **Make the folder.** Replace the commit and the version:

   ```bash
   git fetch origin
   git worktree add --detach ../cosit-release <commit>
   cd ../cosit-release && npm ci
   ls supabase/migrations/20261226100000_*.sql      # one file for each version you want to mark. Otherwise stop
   ```

2. **Compare.** Run `supabase/tests/structure.sql` in the SQL editor of the changed project, and in another Supabase project that has exactly the
   same versions. Is there none? Then compare with a throwaway database on your own computer, best with the same Postgres version as live (17).
   Load only the versions that live now has, here those of Dec 21 to 26. Leave out
   what is not on live yet, for example by moving that file out of the new folder:

   ```bash
   createdb cosit_compare
   psql -X -q -d cosit_compare -v ON_ERROR_STOP=1 -f supabase/tests/stub_auth.sql
   for f in supabase/migrations/2026122[1-6]*.sql; do psql -X -q -d cosit_compare -v ON_ERROR_STOP=1 -f "$f" || break; done
   psql -X -d cosit_compare -f supabase/tests/structure.sql
   dropdb cosit_compare
   ```

   Every line must be the same. If one differs, stop until you know why. `stub_auth.sql` imitates the rights that Supabase gives by itself, so
   a difference only in a line about rights can come from there: check it, do not assume it.
3. **Look.** Replace `abcdefghijklmnopqrst` with the project's reference: Supabase → Project Settings → General. It needs `npx supabase login` once.

   ```bash
   npx supabase migration list --remote=abcdefghijklmnopqrst
   ```

   Is this the right project? The version must be missing on the remote side only. Files that were not applied yet may be missing there too. If
   the remote side has a version without a file, stop.
4. **Mark**, then look again. The version is now on both sides:

   ```bash
   npx supabase migration repair --remote=abcdefghijklmnopqrst --status applied 20261226100000
   npx supabase migration list --remote=abcdefghijklmnopqrst
   ```

5. **Clean up:** `cd - && git worktree remove ../cosit-release`

Write `--remote=` with the equals sign and the reference. Without `--remote`, the commands act on the local database; without a reference, on whichever project
the folder is linked to. Always name the versions. This changes only the history, not the tables: for a version marked by mistake, run
the same command with `--status reverted`.

## Known gaps

- Errors in the browser are not recorded, and there are no product analytics. What the hourly check does notice: [RUNBOOK.md](../engineering/RUNBOOK.md).
- Limits of our own exist for reading job links, for reported errors, and, once the owner [switches them on](../engineering/RUNBOOK.md#limit-sign-in-tries), for
  sign-in. Sign-in also has those of Supabase Auth.
- Daily backups are [built and not installed](../engineering/RUNBOOK.md#back-up-and-restore). Until then they are made by hand.
- No load test, and no accessibility audit.
