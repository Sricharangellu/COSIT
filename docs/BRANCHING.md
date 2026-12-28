# Branches and environments

| Branch | Purpose | Deploys to |
| --- | --- | --- |
| `dev` | Daily work is merged here | Vercel preview |
| `test` | Release candidate, verified before going live | Vercel preview |
| `main` | Production | Vercel production |

## Everyday flow

1. Branch from `dev`: `git switch -c feature/name origin/dev`
2. Pull request into `dev`. Merge when CI is green.
3. Pull request `dev` -> `test`. Try the change on the test preview.
4. Pull request `test` -> `main`. Use **Create a merge commit**, never squash or rebase.

For an urgent fix, branch `hotfix/name` from `main`, open a pull request into `main`, then bring it back into `dev`.

## What is enforced

The repository is private on the free GitHub plan, so GitHub cannot block a merge or push. Instead:

- **Production build guard** (`vercel.json`): Vercel skips the production build unless `main` was updated by a
  merge commit from `test` or `hotfix/*`. It needs "Automatically expose System Environment Variables" on in Vercel.
- **Branch flow check** (GitHub Actions): turns red on a pull request from the wrong branch, or a direct push.
- **Local hook**: rejects `git push` to `main` or `test`. It is switched on by `npm install`.

These can be bypassed by someone who means to (web editor, `--no-verify`, editing the guard files).
They protect against mistakes.

## Databases

Preview deployments must not use the production database. In Vercel, give the Preview environment its own
Supabase URL and key.
