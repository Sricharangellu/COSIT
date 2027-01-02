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

GitHub's **Revert** button makes a branch like `revert-46-test`, which may go straight into `main` too. Merge it with a merge commit and bring it back
into `dev`. Git then counts the reverted change as merged already: to release it again later, first revert the revert. When the live site
is broken, going back a version in Vercel is faster: [RUNBOOK.md](engineering/RUNBOOK.md#go-back-a-version).

## Security updates from Dependabot

GitHub always opens these against the default branch, `main`, whatever `target-branch` says
([reference](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#target-branch-)).
`.github/dependabot.yml` therefore names their branches `hotfix/...`, and they follow the path of an urgent fix:

1. Read what changed, wait for green CI and try the preview if Vercel builds one.
2. Merge into `main` with **Create a merge commit**. This releases to the live site, so it needs the owner's yes like any release.
3. Bring `main` back into `dev` with a pull request from a short-lived branch. Its description says `Mode: Fast, because it only brings main back into dev`.

If one arrives as `dependabot/...` instead, the branch flow check refuses it, and merging it anyway would not reach the live site.
Make a branch with an allowed name from it, open a pull request into `main` from that, and close the first one:

```bash
git fetch origin && git switch -c hotfix/<package> origin/dependabot/<rest of the name>
```

The setting works only once `dependabot.yml` is on `main`, and "Dependabot security updates" must be on in the repository's settings.

## What is enforced

The repository is public, so GitHub can lock `main` and `test` for free. **That is not switched on yet** (Jan 2, 2027). Until then:

- **Production build guard** (`vercel.json`): Vercel skips the production build unless `main` was updated by a
  merge commit from `test`, `hotfix/*` or a revert. It needs "Automatically expose System Environment Variables" on in Vercel. If a build
  was skipped by mistake: [RUNBOOK.md](engineering/RUNBOOK.md#the-live-site-stays-old-after-a-merge).
- **Branch flow check** (GitHub Actions): turns red on a pull request from the wrong branch, or a direct push.
- **Decision form** (GitHub Actions): turns red on a pull request without its decision mode, or without the record it needs ([DECISION_ENGINE.md](engineering/DECISION_ENGINE.md), section 6).
- **Local hook**: rejects `git push` to `main` or `test`. It is switched on by `npm install`.

These can be bypassed by someone who means to (web editor, `--no-verify`, editing the guard files).
They protect against mistakes.

## Databases

Preview deployments must not use the production database. In Vercel, give the Preview environment its own
Supabase URL and key.
