---
name: review-release
description: Decide whether a COSIT branch or pull request is ready to release, with a go or no-go. Read-only.
argument-hint: [pull request number or branch]
---
Check: $ARGUMENTS (the current branch if empty). Do not deploy, merge, push or change any database.
A release is a Critical decision. These checks are the facts for it: run `/decide` with them, then the owner says yes or no.

1. **Checks:** CI is green on the exact commit. No conflict with the base.
2. **Database:** list the migrations it adds. Look for a version used twice across open pull requests. Compare the live history
   (`npx supabase migration list --remote=<project reference>`) and schema with the files, in a folder that holds exactly the files to
   release: "Mark a migration as applied" in `docs/architecture/EDD.md`. Report everything that differs, and what applying them would do to it.
3. **Order:** does the current code keep working after the database change? Does the new code need it first?
4. **Settings:** environment variables in the code against `.env.example`; new redirect addresses in Supabase or Google.
5. **Access:** new tables, policies, functions and actions have tests for another workspace, a role without access and `anon`.
6. **Way back:** a recent backup, and rollback steps for code and database. Does the previous version work with the new database, and does the
   hourly check pass on it?
7. **Documents:** changelog and status are true, and `docs/releases/` has a page for this release.

Answer **go** or **no-go** first, then blockers, risks, what you could not check, and the release steps in order, marking
those that need the owner's approval.
