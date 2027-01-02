# A check on every pull request asks for the mode and the record, and roles name the skills they read

| | |
| --- | --- |
| **Date, commit read** | Jan 2, 2027, `eb9700c` |
| **Mode** | Standard: it touches `.github/`, `scripts/` and `.claude/`, and nobody's data or access |
| **Decision** | A script in CI checks the form and fails (A). Role files name the `SKILL.md` to read (S2). Records are named by date (N2) |
| **Owner's approval** | The goal: given, Jan 2, 2027, in the project chat: put the agents and the decision process to work, with skills where needed. The merge: pending |
| **Status** | Implemented, in review |

## Problem

The process of [0001](0001-decision-process.md) was only text. Nothing noticed a missing mode or record, no role file named the skills that the process promises, and its first use in
[pull request 75](https://github.com/Sricharangellu/COSIT/pull/75) showed gaps. It serves no section of the PRD: it is about how we work.

## Options and independent votes

| How is the form checked? | How do roles get skills? | How are records named? |
| --- | --- | --- |
| **A** script in CI, fails | **S1** `skills:` in the role's header, full text loaded at every start | **N1** next number, duplicates refused |
| **B** Claude's hook before a commit | **S2** a line in the role file: what to read, and when | **N2** date and short name |
| **C** a line in the template, a reviewer looks | **S3** the lead names the skill each time | |
| **D** like A, only warns | | |

All three voters, each alone in round 1, chose **A and S2**. Reasons: B never sees the description and covers only Claude; C had just failed, because pull request 75 names no mode; without
locked branches A already only warns, so D would be quieter still. S1 loads about 17 KB into every run, also for votes that have nothing to do with the database. S3 depends on memory. N came up in round 2: all three chose **N2**.

## Who took part

| Agent | Role | Date | Commit read | Own vote or verdict |
| --- | --- | --- | --- | --- |
| `devops-release-engineer` | Voter, 2 rounds | 2027-01-02 | `eb9700c` | A, S2, N2 |
| `qa-engineer` | Voter, 2 rounds | 2027-01-02 | `eb9700c` | A, S2, N2 |
| `security-engineer` | Voter, 2 rounds | 2027-01-02 | `eb9700c` | A, S2, N2 |
| `solution-architect` | Evaluator, proposed nothing | 2027-01-02 | `eb9700c` | Accept with changes |

The session offered all ten roles. The lead wrote the options, the combined design and the code.

## Debate

| Objection to the own choice | Answer |
| --- | --- |
| Green may be taken for approval | The check is called "Decision form" and says that it looks at the form only |
| A pull request can change its own checker | It catches forgetting, not intent. It has no secrets and only reads. `code-reviewer` reads changes to it with special care |
| "Because" may become the easy way out | The reviewer may refuse it, and the retrospective counts it. The reason itself is not printed, because it is someone else's text |
| With next numbers, two pull requests can both be green with the same number | Names by date |
| An emergency cannot wait for a record | `Mode: Incident`, only for `hotfix/*` and reverts into `main` |

## Evaluator

Accept with changes, no Critical or High finding. By command on the 28 merges into `dev`: 7 Critical, 16 Standard and 5 Fast by path, so the reason must be allowed. Required, and done: sign-in files added to the
Critical paths, a reason also for Standard, the output says what paths cannot show, draft release pages count, a test that the script and the table agree, and every text that said "nothing checks".
The evaluator did not look at the finished version. `code-reviewer` did, below.

## Red team

Not part of Standard.

## Scores

Skipped: one option was left for each question.

## Consensus and dissent

Three of three, and the evaluator. Risks that stay: an invented record passes, and nothing is blocked until the owner locks the branches.

## Decision and reason

A, S2 and N2. It catches what was really forgotten, costs seconds for each pull request and adds no package. From the first use of the process, `/decide` now also says: the red team finishes before the evaluator, a
design that changes afterwards is looked at again, a Critical choice is not built before the yes, and a record is read for open weaknesses before it is published.

*Change when* most pull requests need a "because", or the owner locks the branches and wants the content enforced too.

## Evidence

- Code: `scripts/check-decision.mjs`, `.github/workflows/decision-form.yml`, `.claude/skills/decide/prompts.md`, the role files.
- Tests: `npm run test:process`.
- `code-reviewer`, a separate run on Jan 2, 2027 on the finished change: approve after small fixes, no Critical or High finding. Its ten findings were corrected. The main ones: older branches would have failed
  for a missing script, and a hotfix into `main` passed as Fast. The same run looked at the corrections and found one more Low, which was
  corrected with a test. A second,
  separate `code-reviewer` checked that line, the roadmap text and the last document lines, found six Low, and approved the corrections.
- This decision was the first run of `/decide` from start to end: four agents, one debate round, within the limit.
- **Not checked:** a pull request from a fork, and whether agents always follow the line about skills.
