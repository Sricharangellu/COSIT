---
name: cosit-ship
description: Plan, build, verify and deploy a change to COSIT (Next.js 16, Supabase, Vercel). Use for any COSIT feature, fix, auth change or release.
---

# COSIT: build and ship

## 1. Read before writing
- Read `README.md` and `AGENTS.md`. This Next.js version differs from older ones: check `node_modules/next/dist/docs/`.
- Reuse `src/components/ui.tsx` and `action-form.tsx`. Don't add a UI library without asking.

## 2. Plan
State the change, the files, database and security effects, and how it will be tested.
For anything large, get approval of the plan before editing (Plan Mode in Claude Code).

## 3. Build in small steps
- Schema changes go in a new file in `supabase/migrations/`; never edit an applied one.
- Every table has `user_id` and row-level security; extend `supabase/tests/rls_test.sql`.
- Every server action verifies the user with `getUser()` and validates input with Zod.
- Secrets stay in `.env.local` or Vercel. Only public values get the `NEXT_PUBLIC_` prefix.

## 4. Verify
```bash
npm run lint && npm run typecheck && npm test && npm run build
npm run test:db   # if the database changed; needs Postgres
```
Then `npm run dev` and try the change in a browser. Report what was not tested.

For auth changes, walk through: sign up, confirm email, log in, log out, forgot password,
reset, log in with the new password, and an expired or reused link.

## 5. Ship (ask before pushing or deploying)
- Work on a branch. Run `git status`, stage files by name, write a message that says what changed.
- Open a pull request and wait for CI. Vercel deploys what is merged to the production branch.
- Supabase URL configuration must list `/auth/confirm` and `/auth/recovery` on the production domain.
- Apply migrations to the production database before code that needs them goes live.
- After deploy, repeat the walkthrough on the live URL.

## If a build misbehaves
Read the first error. Delete `.next` and rebuild only if the cache looks stale.
