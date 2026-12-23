# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Next.js 16 — do not trust training data

This repo runs **Next.js 16.5.3 + React 19** with the App Router, Server Actions, Tailwind 4,
and Turbopack. APIs and conventions differ from older Next.js. `AGENTS.md` (auto-generated and
re-added by `next dev`) directs you to read the relevant guide in `node_modules/next/dist/docs/`
before writing framework code — follow that. One concrete consequence already in the tree: the
middleware lives in **`src/proxy.ts`** (exporting `proxy`, not `middleware`). Commit the
`AGENTS.md` block with your work rather than fighting its regeneration.

## Commands

```bash
npm run dev          # next dev (Turbopack)
npm run build        # next build
npm run lint         # eslint (flat config, eslint-config-next)
npm run typecheck    # tsc --noEmit
npm test             # vitest run — unit tests, src/**/*.test.ts only
npm run test:db      # applies migrations to a throwaway DB + runs the RLS suite (needs local Postgres 15+)
```

- **Full local gate (matches CI):** `npm run lint && npm run typecheck && npm test && npm run build`,
  then `PGHOST=localhost PGUSER=postgres npm run test:db`.
- **Single unit test:** `npx vitest run src/lib/validation.test.ts` (or `-t "<name>"` for one case).
- `test:db` (`scripts/test-db.sh`) connects via standard `PG*` env vars as a superuser, creates a
  temp database, loads `supabase/tests/stub_auth.sql` (stubs the `auth` schema so the schema applies
  on plain Postgres), applies every `supabase/migrations/*.sql`, then runs `supabase/tests/rls_test.sql`.
- Env: copy `.env.example` → `.env.local`. `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  are required; `src/lib/env.ts` throws a clear error if they are missing.

## What COSIT is

A personal employment CRM for job seekers (US IT consultants working through staffing vendors). It
tracks companies (vendor / end client / employer), contacts, jobs, and the **submissions** that
connect a job to the routes you were sent through — plus tasks, an activity log, a pipeline board,
a dashboard, and an optional read-only Gmail sync. See `README.md` for the feature table and roadmap.

## Security model — the central architectural invariant

This is the most important thing to preserve. Isolation is enforced in **three layers**, and every
new feature must honor all three:

1. **`src/proxy.ts`** — refreshes the Supabase session cookie and keeps signed-out visitors out of
   `/app`. Explicitly an *optimistic* check only; never the real authorization boundary.
2. **`requireUser()` in `src/lib/auth.ts`** — the single data-access entry point. Call it at the top
   of **every** `/app` page and **every** server action. It runs `supabase.auth.getUser()` (verifies
   the session server-side), redirects to `/login` on failure, and returns an **RLS-scoped** Supabase
   client (`src/lib/supabase/server.ts`, bound to the user's cookies). It is `react.cache`-wrapped,
   so repeated calls within one request are free.
3. **Postgres Row-Level Security** — the real backstop. Every table carries `user_id` and RLS limits
   select/insert/update/delete to the caller's own rows. Child records reference parents through
   **composite `(id, user_id)` foreign keys**, so a forged or guessed id can never attach a row to
   another user's record. `anon` has no table access. `plan` is protected by a trigger (only the
   service role / future billing webhook may change it). `supabase/tests/rls_test.sql` proves these
   rules and runs in CI on every push.

**When adding any table:** give it `user_id`, enable RLS with owner-only policies, use composite
`(id, user_id)` FKs to parents, and extend `rls_test.sql`. When adding any mutation: it must be a
server action that calls `requireUser()` and validates input with Zod — never trust client input or
rely on RLS alone for validation.

## How a request flows

- **Reads** are React Server Components under `src/app/app/**`. They `requireUser()`, query through
  the RLS-scoped client, and render. Route groups: `src/app/(auth)/` (login/signup, unauthenticated
  layout) and `src/app/app/` (the authenticated product, with `_components/` for shared UI).
- **Writes** are Server Actions (`"use server"`) in `src/app/app/actions.ts` and `gmail-actions.ts`.
  Pattern: `requireUser()` → `parseForm(schema, formData)` (Zod) → Supabase query → map DB errors via
  SQLSTATE (`23505` = unique/duplicate, `23503` = missing FK) → `revalidatePath(...)`. Forms post to
  actions through `src/components/action-form.tsx`, driving a `FormState` object for inline errors.
- **Auth route handlers** live in `src/app/auth/*` (email confirm, Google OAuth start/callback,
  sign-out) as Next.js Route Handlers, not actions.

## Code layout conventions

- **`src/lib/domain.ts`** — pure domain logic: the enum string-unions (`CompanyKind`,
  `SubmissionStatus`, …) and their display-label maps, pipeline column order, check-in rules. **No
  I/O**, so it is directly unit-tested (`domain.test.ts`). These unions mirror the Postgres enums in
  the migrations — keep the two in sync.
- **`src/lib/types.ts`** — hand-written row shapes for each table, kept in sync with
  `supabase/migrations/` manually (there is no generated types file).
- **`src/lib/validation.ts`** — Zod schemas + `parseForm` helper shared by every server action.
- **`src/lib/gmail*.ts`** — optional read-only Gmail sync (OAuth, header-only parsing, token
  encryption with `GMAIL_TOKEN_KEY`). The Gmail UI stays hidden until `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`, and `GMAIL_TOKEN_KEY` are all set. Each `gmail*.ts` has a sibling test.
- **`@/*`** path alias → `src/*` (configured in both `tsconfig.json` and `vitest.config.mts`).
- **`src/lib/supabase/server.ts`** and anything importing it use `import "server-only"` — do not pull
  these into Client Components.

## Database

Schema lives in `supabase/migrations/` as timestamped SQL (`*_init.sql`, `*_gmail.sql`), applied with
the Supabase CLI (`npx supabase db push`) or pasted into the SQL editor. There is no ORM — migrations
are the source of truth for the schema; `src/lib/types.ts` and the `domain.ts` enums mirror them.
Edit the SQL and the mirrors together, and prove isolation changes in `supabase/tests/rls_test.sql`.
