# COSIT

**Your career. Your contacts. Your opportunities. One system.**

COSIT is a personal employment CRM for job seekers, starting with US IT consultants who work
through staffing vendors. It tracks vendors, recruiters, end clients, jobs and the submissions that
connect them, so you never lose track of who submitted you where.

Requirements, design, status and decisions are in [`docs/`](docs/product/PROJECT_STATUS.md).

## What's in the MVP

This is what the code of this branch does. What is live is in [PROJECT_STATUS.md](docs/product/PROJECT_STATUS.md).

| Area | What it does |
| --- | --- |
| Accounts | Email + password sign-up with email confirmation, password reset and change, signing out other devices, deleting the account (Supabase Auth), profile with target rate and work authorization |
| Vendors | Staffing vendors, end clients and direct employers, with a relationship such as Preferred or Do not use. Archive instead of delete |
| Contacts | Recruiters and hiring managers linked to their company, with "time to check in" after 14 quiet days |
| Jobs | One record per real role at one end client: location, work mode, employment type, duration, pay, skills, reference ID |
| Add a job | From a public link or pasted text, checked by you before it is saved, or by hand. Names similar jobs you already have |
| Submissions | Many per job (Vendor A, Vendor B, direct), each with its own page: rate, RTR and its expiry, next step, interviews, notes, timeline. One active submission per job and vendor; a second one needs a reason |
| Submissions table | All submissions with filters, sorting, columns, CSV, and changes to several at once |
| Saved views | Filters and sorting under a name, for submissions, jobs, vendors and contacts. One can open first |
| Search | One field on every personal page, over jobs, submissions, companies and contacts |
| Duplicate warning | Flags a job when more than one route has sent your profile to the client |
| Today, job stages | What to do next within your time per day. Hidden unless `COSIT_JOB_SEARCH=on`. The code needs all migrations either way |
| Resumes | Versions that never change, stored in the database, and which one went with which application. Same setting |
| Job import and match | Import jobs from a CSV file, and see how well each one fits what you confirmed about yourself, with reasons. Same setting |
| Pipeline | Ten columns: new opportunity → vendor contacted → RTR pending → RTR signed → submitted (with screening) → interview → offer → hired, rejected or withdrawn |
| Tasks | Follow-ups with due dates, linked to a company, contact or job |
| Activity log | Notes, calls, email links and meetings against a contact, company or job |
| Dashboard | Submission counts that open their lists, upcoming interviews, tasks due this week, contacts to check in with |
| Gmail (optional) | Read-only Connect Gmail in Settings: logs emails exchanged with saved contacts as activities (headers only, de-duplicated, token encrypted), and suggests recruiters from their signatures (no text is kept) |

Not yet built (by design, see the roadmap below): Outlook sync, calendar, AI features, billing.
The app never claims an email was sent or a call placed; activities are logged by the user.

## Stack

Next.js 16 (App Router, Server Actions) · TypeScript · Tailwind CSS 4 · Supabase (Postgres, Auth,
row-level security) · Zod · Vitest · Vercel.

## Security model

- Every table has row-level security. Records belong to a workspace, and only its members can reach them, as far as their
  role allows (see Workspaces below). Profiles and Gmail connections are private to one person.
- Records link to each other through composite `(id, workspace_id)` foreign keys, so nobody can attach a record to
  another workspace's company, contact or job even with a guessed id.
- `anon` has no table access at all. Users cannot change their own `plan` (reserved for a future billing webhook).
- Every server action re-checks the session with `supabase.auth.getUser()` and validates input with Zod.
- `supabase/tests/rls_test.sql` proves the isolation rules; CI runs it on every push.

## Workspaces

**Hidden at launch.** Set `COSIT_COMPANIES=on` to open this side. Without it, `/w`, `/workspaces`, `/onboarding` and `/invite`
lead back to `/app`. The setting hides features; the database rules below protect the data either way.

Everyone has a personal workspace and can create organizations, invite colleagues and give them roles. Each workspace has
its own contacts, companies, tasks and activities, with search, CSV import, duplicate merging and follow-up reminders.
The job search pages under `/app` show the records of the personal workspace.

- The address contains the workspace (`/w/<id>`). `requireWorkspace` checks membership on every page, and the database
  checks it again. People can only read workspaces they belong to, and nobody writes these tables directly: every change
  goes through a function that checks the caller's role (`supabase/migrations/20261223000000_workspaces.sql`).
- Every business table has a required `workspace_id` and policies built on `workspaces_with('area.read')` and
  `workspaces_with('area.write')`. Links between records include the workspace, so they cannot cross it.
- The server sends the workspace of the page with every query (`x-workspace`). It only narrows what a page can see, so a
  page never mixes workspaces. Use the `supabase` that `requireWorkspace` or `requireUser` returns.
- `user_id` on a record means who added it. A company's records stay when that person's account is deleted.
- Roles and what they allow are rows in `roles` and `role_permissions`. Only owners can choose admins and owners.
- An invitation link works once, for 7 days, for the invited and confirmed email. Only a hash is stored. The app does
  not send invitation emails: whoever invites copies the link.
- Rollback: drop the tables and functions the migration creates. It changes nothing that existed before.
  `20261224000000_workspace_crm.sql` does change the existing tables. Take a backup before running it, and restore that
  backup to undo it. The app version before it keeps working with the new tables, so the app alone can be rolled back.

## Recruiting

Organizations have candidates, jobs, submissions, interviews, offers and placements, for the owner, admin and recruiter
roles. Personal workspaces keep the job search under `/app`.

- A candidate is a contact plus details in `candidates` that only recruiting roles can read. The contact itself (name,
  email, phone, calls) is visible to everyone who can see contacts.
- The rules are in the database (`supabase/migrations/20261225000000_recruiting.sql`), so no screen or API call can skip them:
  - approving a candidate needs all five checks, each with evidence, a name and an optional expiration date. Nobody is
    approved automatically, any changed check withdraws the approval, and an expired check stops it from counting;
  - what a candidate says about their visa is stored for reference and never counts as a check;
  - sending a submission also needs a signed right to represent, the candidate's agreement to that job and rate, and
    eligibility confirmed for that job. A new rate or vendor needs a new agreement;
  - a placement needs an accepted offer and checks that are still valid on that day.
- What was sent, offered or placed cannot be deleted or rewritten. Decisions are in the audit log.
- An application is a submission with the status "New opportunity" (stored as `prospect`): linked to the job, not sent yet.
- Not built yet: resume and document files, and candidate or employer logins.
- Rollback: the migration adds to what exists, and the app version before it keeps working. To remove it, restore a backup
  from before it ran.

## Finance

Organizations have rates, hours, one-time fees, invoices, payments, commissions, expenses and revenue splits, for the
owner, admin and finance roles. Recruiters and members see none of it. Finance sees who is placed where, but no candidate records.

- The rules and every calculation are in the database (`supabase/migrations/20261226000000_finance.sql`). The app can only
  read these tables; each change goes through a function that checks the role and writes the audit log.
- Amounts are whole cents and percentages are hundredths of a percent. Each amount is rounded once, half up.
- Rates belong to a placement and have a first day. Approving hours fixes their amounts, so new rates never change the past.
- Nothing is edited or deleted after approval. A mistake is cancelled with a reason and entered again; a wrong payment is a refund.
- Hours are on one invoice at most. An invoice cannot be paid beyond its total, or cancelled while it has payments.
- A commission is a percentage of bill minus pay, and is due once the client has paid the whole invoice.
- A split agreement has any parties and shares that add up to 100%, for one placement or all. It shares revenue or margin
  (billed minus pay, burden, vendor fee and commission), counted when invoiced or when collected. The same money is
  never shared twice under one agreement, and only one agreement can cover it.
- The app records money. It does not move any, run payroll, or work out taxes. Overtime is what someone enters: the app
  does not decide when it is owed. Ask an accountant or attorney about overtime, tax and worker classification.
- Not built yet: sales tax on invoices, sending invoices by email, currencies other than USD, and splits of net profit or
  fixed amounts.
- Rollback: the migration only adds to what exists, except that a placement with entered hours can no longer be
  cancelled or end before them. The app version before it keeps working. To remove it, restore a backup from before it ran.

## Run it locally

1. Create a free project at [supabase.com](https://supabase.com) (or run `npx supabase start` with Docker).
2. Apply the schema to your new, empty project: `npx supabase link --project-ref <ref>` then `npx supabase db push --remote`
   (or paste each file in `supabase/migrations/` into the SQL editor, in order).
3. `cp .env.example .env.local` and fill in the project URL and anon key (Project settings → API).
4. `npm install && npm run dev`, then open http://localhost:3000.

## Tests

```bash
npm run lint && npm run typecheck && npm test   # app
PGHOST=localhost PGUSER=postgres npm run test:db # schema + RLS against any Postgres 15+
npm run build:test && npm run test:e2e           # in a browser; needs the same Postgres, Playwright and PostgREST
```

## Deploy (Vercel + Supabase)

1. Supabase project → **Authentication → URL configuration**: set Site URL to your production URL and add
   `https://<your-domain>/auth/confirm**` to the redirect URLs (the `**` lets invitation links survive confirmation) and
   `https://<your-domain>/reset-password` for password resets.
2. Supabase → **Authentication → Providers → Email**: keep "Confirm email" on. Set up custom SMTP before
   inviting anyone: the built-in sender only delivers to members of your Supabase team.
   In the same place, switch on "Require current password" and keep "Secure email change" on. Then try a password reset: its link
   must still work. Keep "Require reauthentication when changing password" off: COSIT cannot ask for its emailed code. Under **Authentication → Emails**, switch on the security emails "Password changed" and "Email address changed".
   Under **Multi-factor**, switch the authenticator app off until COSIT has a page for its codes.
3. Import this repo in Vercel and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and
   `NEXT_PUBLIC_SITE_URL`. Set `NEXT_PUBLIC_SUPPORT_EMAIL` too, so people know whom to ask. Deploy.
4. Sign up with a real email, confirm, and walk through: add vendor → contact → job → two submissions → mark both
   submitted (duplicate warning should appear) → log a call → add a task.

## Gmail setup

1. Google Cloud Console → enable the **Gmail API**.
2. **OAuth consent screen**: External, app name COSIT, privacy policy `https://<your-domain>/privacy`,
   scopes `openid`, `email`, `gmail.readonly`. While the app is in *Testing*, add each tester's Gmail address
   under Test users (max 100). Public launch needs Google verification of the restricted `gmail.readonly` scope.
3. **Credentials → OAuth client ID (Web)**, redirect URI `https://<your-domain>/auth/google/callback`.
4. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GMAIL_TOKEN_KEY` (`openssl rand -base64 32`) in Vercel.
   The Gmail card stays hidden until all three are set.

## Roadmap

What COSIT must do is in [docs/product/PRD.md](docs/product/PRD.md), and the order of work in [docs/product/ROADMAP.md](docs/product/ROADMAP.md).
