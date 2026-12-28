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
              └── Gmail API (optional, read-only)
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
| `src/app/app/actions.ts` | Personal companies, contacts, jobs, submissions, tasks, activities, profile | `requireUser()` |
| `src/app/app/account-actions.ts` | Change the password, sign out other devices | `requireUser()`, and the current password for a new one |
| `src/app/app/gmail-actions.ts` | Gmail sync, suggestions, disconnect | `requireUser()` |
| `src/app/workspace-actions.ts` | Workspaces, invitations, members | `requireUser()`, then database functions |
| `src/app/w/[id]/_crm/actions.ts` | Shared contacts, companies, tasks, activities, import, merge | `open()`: `crm.write` |
| `src/app/w/[id]/_recruiting/actions.ts` | Candidates to placements | `recruiting.write` |
| `src/app/w/[id]/_finance/actions.ts` | Rates, hours, invoices, payments, splits | `finance.write` |

Route handlers: `/auth/confirm`, `/auth/signout`, `/auth/google/start`, and `/auth/google/callback`, which saves the Gmail connection.
`/app/contacts/export` downloads the personal contacts as CSV. `/api/health` tells everyone whether COSIT works, without details.

Database errors become messages by code: `23505` duplicate, `23503` missing link, `42501` not allowed, `P0001` a message
written for the user.

Supabase returns errors instead of throwing them. Pages read through `must()` or `maybe()` (`src/lib/query.ts`), which show the error page when a
read fails. ESLint refuses a database call whose error is ignored. `tests/e2e/failures.mjs` refuses every read of the personal pages in turn.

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
| Browser | `npm run build:test && npm run test:e2e` | Workspaces, CRM, recruiting and finance journeys |

CI runs all four on every pull request. Add a test at the lowest layer that can catch the problem. A bug fix starts with a test
that fails.

**Run `build` and `typecheck` one after the other**, as CI does. The build rewrites `.next/types` while the type check reads it, so
together they can fail with "Cannot find module './routes.js'". The browser suites also run one at a time: they share ports 3111,
54999 and 55000.

**Browser tests on a Mac:** `npm install --no-save playwright && npx playwright install chromium`, then download the PostgREST version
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
   live schema with the files, then mark exactly those versions with
   `npx supabase migration repair --remote --status applied <versions>`. From CLI 3.7, commands act on the local database unless
   given `--remote`.
5. Walk through the changed journey on the live address.

**Rollback:** see [RUNBOOK.md](../engineering/RUNBOOK.md#go-back-a-version). Database rollback is described for each area in the README; for
`20261224000000_workspace_crm.sql` it means restoring a backup.

## Known gaps

- Errors in the browser are not recorded, and there are no product analytics. What the hourly check does notice: [RUNBOOK.md](../engineering/RUNBOOK.md).
- No rate limits of our own; only those of Supabase Auth.
- No separate staging database is documented, and restoring a backup has not been rehearsed.
- No load test, and no accessibility audit.
