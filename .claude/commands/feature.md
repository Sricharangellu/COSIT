---
description: Take one feature or GitHub issue from requirement to a tested change
argument-hint: <issue number or feature>
---
Work on: $ARGUMENTS

1. **Requirement.** Read the issue if there is one (`gh issue view`), the matching part of `docs/PRD.md`, and the milestone in
   `docs/PROJECT_STATUS.md`. If acceptance criteria are missing, propose them.
2. **Existing work.** Check open pull requests and branches for the same change before writing any. Read the code it touches.
3. **Plan.** Name the files, the database and access effects, and the tests. For a schema change, a new dependency, or work across
   several areas, stop and get approval of the plan. For a small change, state it and go on.
4. **Build** on a branch from the right base, following `CLAUDE.md`. Stay within the scope.
5. **Test.** Add tests at the lowest layer that catches the problem. Run lint, types, unit tests and build, and `npm run test:db` if
   the database changed. Fix the causes of failures; do not weaken a test. Try the change in a browser.
6. **Review.** Read your own diff. If access, policies or server actions changed, apply the checklist in `.claude/agents/access-reviewer.md`.
7. **Document.** Add a line to `docs/CHANGELOG.md`, and update only the other documents that are no longer true.
8. **Report** what is done against each criterion, what was not tested, and what is left. Ask before committing or pushing, unless
   the user already said to.
