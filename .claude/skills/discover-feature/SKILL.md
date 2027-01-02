---
name: discover-feature
description: Turn a COSIT idea or issue into agreed requirements, a design and a task list before any code is written. Use for new features or unclear requests.
argument-hint: <issue number or idea>
---
Prepare: $ARGUMENTS. Write no application code.

First name the mode, Standard or Critical, and follow `docs/engineering/DECISION_PROCESS.md` for the votes, the evaluator and the record.

1. **Existing work.** Check issues, open pull requests, branches and `docs/product/`. It may already exist or be decided.
2. **Gaps.** Read the code and documents first, then ask the user only what they cannot answer, with a recommendation for each question.
3. **Requirement.** Who needs it, what changes for them, acceptance criteria that can pass or fail, and what is out of scope.
4. **Design.** Files, tables, access, failure cases, tests and the way back. Reuse before building.
5. **Tasks.** Small steps in order, each with its own check.
6. **Approval.** Show the plan and stop until the user agrees. Then record the agreed behavior in the task and `docs/product/ROADMAP.md`, and a choice
   that is hard to undo in `docs/decisions/DECISIONS.md`.

The voters are separate agents, as the decision process says. Next step: `/execute-task`.
