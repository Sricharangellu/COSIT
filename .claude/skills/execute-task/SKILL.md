---
name: execute-task
description: Take one agreed COSIT task or GitHub issue from requirement to a tested change. For a bug use /bugfix.
argument-hint: <issue number or task>
---
Work on: $ARGUMENTS

1. **Requirement.** Read the issue if there is one (`gh issue view`), the matching part of `docs/product/PRD.md` and `docs/product/ROADMAP.md`, and the milestone in
   `docs/product/PROJECT_STATUS.md`. If the requirement is unclear or large, use `/discover-feature` first.
2. **Existing work.** Check open pull requests and branches for the same change before writing any. Read the code it touches.
3. **Plan.** Name the mode (`docs/engineering/DECISION_ENGINE.md`). Standard or Critical without an approved record: run `/decide` first. Name the files, the database and access effects, and the tests. For a schema change, a new dependency, or work across
   several areas, stop and get approval of the plan. For a small change, state it and go on.
4. **Build** on a branch from the right base, following `CLAUDE.md`. Stay within the scope.
5. **Test.** Add tests at the lowest layer that catches the problem. Run lint, types, unit tests and build, and `npm run test:db` if
   the database changed. Fix the causes of failures; do not weaken a test. Try the change in a browser.
6. **Review.** Read your own diff. Every change to code also gets a separate `code-reviewer`. If access, policies or server actions changed, apply the checklist in `.claude/agents/security-engineer.md`.
7. **Document.** Add a line to `CHANGELOG.md`, and update only the other documents that are no longer true.
8. **Report** what is done against each criterion, what was not tested, and what is left. Ask before committing or pushing, unless
   the user already said to. The pull request names the mode, and the record if there is one.
