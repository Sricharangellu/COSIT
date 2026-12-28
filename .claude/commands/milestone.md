---
description: Check a milestone against its definition of done
argument-hint: <milestone, for example M5>
---
Evaluate: $ARGUMENTS

1. Read its row and the definition of done in `docs/product/PROJECT_STATUS.md`, and its criteria in `docs/product/PRD.md`.
2. Collect evidence for each point: code, tests, CI result of the pull request, open issues. A description or a checked box is not evidence.
3. Give a table: criterion, met / not met / not checked, evidence.
4. Conclude with one status: Completed, In progress, Needs rework or Not started. "Not checked" on any point means it is not Completed.
5. For rework, say whether the cause is the requirement, design, code or tests, and what to do first.
6. Update `docs/product/PROJECT_STATUS.md` with the status and date. Change nothing else.
