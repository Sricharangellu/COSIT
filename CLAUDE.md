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
npm run test:db      # applies migrations to a throwaway DB + runs the SQL tests (needs local Postgres 15+)
npm run build:test && npm run test:e2e   # browser tests (also need Playwright and PostgREST)
# npm run dev hides the company side, as at launch. COSIT_COMPANIES=on npm run dev shows it
```

- **Full local gate (matches CI):** `npm run lint && npm run typecheck && npm test && npm run build`,
  then `PGHOST=localhost PGUSER=postgres npm run test:db`.
- **Single unit test:** `npx vitest run src/lib/validation.test.ts` (or `-t "<name>"` for one case).
- `test:db` (`scripts/test-db.sh`) connects via standard `PG*` env vars as a superuser, creates a
  temp database, loads `supabase/tests/stub_auth.sql` (stubs the `auth` schema so the schema applies
  on plain Postgres), applies every `supabase/migrations/*.sql`, then runs the suites in `supabase/tests/`.
- Env: copy `.env.example` → `.env.local`. `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  are required; `src/lib/env.ts` throws a clear error if they are missing.

## What COSIT is

A CRM for contract work. `/app` is one person's job search: companies, contacts, jobs and the **submissions** that connect a job
to the vendors you were sent through. `/w/<id>` is an organization's workspace: shared CRM, recruiting and finance.

## Where to look

| Question | File |
| --- | --- |
| What should it do, for whom | `docs/PRD.md` |
| How is it built, tested and deployed | `docs/EDD.md` |
| Tables, roles, rules for a new table | `docs/DATABASE_SCHEMA.md` |
| What is done, next and broken | `docs/PROJECT_STATUS.md` |
| Why is it like this | `docs/DECISIONS.md` |
| Interface parts and wording | `docs/DESIGN_SYSTEM.md` |
| Rules of each area, setup | `README.md` |
| Anything with AI | the `enterprise-ai-architecture` skill |

## Security model: the central invariant

Every feature must honor all three layers:

1. **`src/proxy.ts`** refreshes the session cookie and redirects signed-out visitors. Optimistic only, never the boundary.
2. **`requireUser()`** (`src/lib/auth.ts`) at the top of every `/app` page and action, or **`requireWorkspace(id)`**
   (`src/lib/workspace.ts`) for `/w/[id]`. Use the `supabase` client they return: it is bound to the user and narrowed to one
   workspace. An id from the browser proves nothing.
3. **Row-level security** is the real boundary. Business tables carry `workspace_id`, with policies built on
   `workspaces_with('<area>.read' | '.write')`. Links use composite `(id, workspace_id)` foreign keys. `user_id` means who added the
   record. `profiles` and `gmail_connections` belong to one person. `anon` has no table access.

Rules that must never be skipped (approvals, placements, all of finance) are database functions, and those tables have no direct
writes. Never use a service-role key. For a new table follow `docs/DATABASE_SCHEMA.md`. Mutations are server actions that check
access and validate with Zod (the Google callback is the one route handler that writes).

## How a request flows

- **Reads:** Server Components call the access function, query, and render.
- **Writes:** Server Actions: access check → `parseForm(schema, formData)` → query or `rpc` → map the error by SQLSTATE →
  `revalidatePath`. Forms use `src/components/action-form.tsx` and a `FormState`. Workspace actions build on `open()` and
  `changer()` in `src/app/w/[id]/_crm/action-helpers.ts`.
- **Route handlers** are for sign-in (`src/app/auth/*`) and downloads (`src/app/app/contacts/export`). Downloads call `requireUser()` too.

## Code conventions

- Pure rules live in `src/lib` (`domain.ts`, `crm.ts`, `recruiting.ts`, `finance.ts`) with a test beside them. No I/O there.
- `src/lib/types.ts` and the unions in `domain.ts` mirror the migrations by hand. Change them together.
- `@/*` means `src/*`. Files that import `server-only` never go into Client Components.
- Gmail stays hidden until `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GMAIL_TOKEN_KEY` are all set.

## How we work

- Commands: `/feature`, `/bugfix`, `/milestone`, `/deploy-check`, `/retrospective`. Reviewers: `access-reviewer`, `qa-tester`,
  `docs-keeper`.
- Check open pull requests before building: the work may already exist.
- Branch from `main` (`feat/`, `fix/`, `docs/`), open a pull request, never push to `main`. GitHub does not enforce this here.
- In the same pull request, add a line to `docs/CHANGELOG.md` and correct the documents the change made untrue. No others.
- Run `build` and `typecheck` one after the other: the build rewrites files the type check reads.
- Fix causes, not symptoms.

## Working method and skills

The user's instructions come first, then the other sections of this file, then these rules, then any skill.

1. **Ask before coding.** Look for missing requirements and gaps first. Ask only what the code and `docs/` cannot answer.
2. **Plan larger work.** Agree on the plan and design, split it into small tasks that each have a check, then build. Small fixes
   need no plan.
3. **Reuse first.** Search `src/components/`, `src/lib/` and the installed packages before writing something new. Ask before
   adding a dependency.
4. **Keep it simple.** Write the least code that solves the problem and change only what the task needs.
5. **Know what a change touches.** Find every caller and every table, policy and test involved before editing.
6. **Test it.** A bug fix starts with a failing test. Report real results and say what was not tested.
7. **Check the interface.** Reuse the existing look. Check phone width, keyboard use, contrast, and the empty and error states.
   Avoid generic AI design: decorative gradients, cards inside cards, filler text.
8. **Answer briefly.** Lead with the result. Never shorten away a failure, a risk or a question that needs a yes.

| Task | Skill |
| --- | --- |
| Database, sign-in or access rules | `supabase`, `supabase-postgres-best-practices` (in this repository) |
| Any code change | `karpathy-coding-guidelines` (if installed) |
| Page, layout, color or type | `ui-ux-pro-max` (if installed) |
| Word, Excel, PDF or slides | `docx`, `xlsx`, `pdf`, `pptx` (if installed) |

If a skill is missing, follow the rules above. Do not install skills or plugins without the user's yes: they can run code and
change how agents behave.

## Working with several agents

One agent is the default. Start others only when the user asks, and not when one can do the task reliably. Then pick the simplest
pattern that fits, and combine patterns only when needed:

| Pattern | Use it when |
| --- | --- |
| Sequential | Steps depend on each other in a fixed order |
| Handoff | The work moves to another specialty |
| Orchestrator and workers | Parts are independent: a lead splits them, workers run in parallel, the lead combines the results |
| Generator and verifier | The result can be checked against criteria: one agent makes it, another checks it, until it passes |
| Group chat | A hard decision needs opposing views |
| Blackboard | Many tasks share one list of tasks, state and results |

- Give each agent a goal, inputs, expected output, limits and a "done when" check. Two agents never edit the same files at once:
  use a separate branch and worktree for each.
- Keep the shared task status current, so that no work is done twice.
- After a failure, find the cause before trying again. After three failed tries, stop and report.
- The lead checks the combined result against the original request. An agent's "done" is not proof: look at the diff and the tests.
- Agents have the same limits as the lead. None may merge, deploy or change the live database without the user's yes.

## Live database

- Ask before anything that changes it: applying SQL, `db push`, `migration repair`. Read-only checks are fine.
- Never edit a migration that is on `main`. Give a new one a version that no open pull request uses.
- Supabase CLI commands act on the **local** database unless given `--remote`.
- Compare the live schema with the files before marking a version as applied. If anything differs, stop and show it.
