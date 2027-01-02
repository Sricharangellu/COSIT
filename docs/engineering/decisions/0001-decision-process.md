# 0001: One decision process, built on the existing rules and agents

| | |
| --- | --- |
| **Date, commit read** | Jan 2, 2027, `9da8c59` |
| **Mode** | Critical: it governs every later change |
| **Decision** | Extend `CLAUDE.md`, `WORKFLOW.md` and the ten agents with [DECISION_ENGINE.md](../DECISION_ENGINE.md). No second organization beside them |
| **Owner's approval** | The owner asked for the process on Jan 2, 2027. **This form of it: given the same day,** with the yes to merge #74 |
| **Status** | In use: merged into `dev` with #74, and used for records 0003 and 0004 (#75, open) and the decision form |

## Problem

The owner wants structured collaboration of several agents at every level: three modes, six methods, 18 roles and permanent records. The repository already had
ten agents, four controls, a workflow and a list of decisions. Two sets of rules would contradict each other sooner or later.

## Options and independent votes

- **X:** 18 agents and a workflow of their own, beside `CLAUDE.md`.
- **Y:** map the 18 roles to the ten agents, one page for the process, one folder for records.

The lead wrote both options. Seven agents voted, each in its own run: `product-manager`, `solution-architect`, `backend-engineer`, `ux-designer`,
`security-engineer`, `qa-engineer`, `devops-release-engineer`. **All seven chose Y.** They saw both options at the same time as the debate questions, so
this was one round and not a vote before a debate.

## Who took part

The session offered all ten agents of the repository. **Ten separate runs took part, not 18:** seven voters, one red team, one evaluator, and one reviewer of the text.
Together they used eight of the ten roles. `frontend-engineer` and `technical-writer` were not started: `ux-designer` covered the frontend view, and the lead wrote the documents. The voters
held several roles each: product and business, architecture with integrations and AI, backend with database and performance, interface with accessibility, release with reliability.
The same seven voters serve 0002.

## Debate

Main points: X creates a second source of rules (all). Fast needs at least a reviewer who is not the author (`qa-engineer`, `solution-architect`). Scores
only when two real options remain, and never above the PRD, the controls or the owner (`product-manager`, `security-engineer`). Nobody changed sides.

## Evaluator

A separate `solution-architect` run that had proposed nothing. **X: reject. Y: accept with changes:** controls stay above the modes, roles held by one agent count
once, a fixed smallest set of agents and a stop rule for each mode, a trial on three tasks. It preferred the folder `docs/decisions/records/`.
The lead kept `docs/engineering/decisions/`, because the owner named it.

## Red team

A separate `security-engineer` run.

| Weakness | Answer |
| --- | --- |
| One model in several roles agrees with itself | One vote for each agent. Agreement is a hint. The lead checks the main claims in the code |
| Invented participants look like real ones | Records name runs, commit and votes. Skipped steps are listed |
| Scores or arbitration replace the owner or a security finding | Ruled out at the top of the process and in "Stop entirely" |
| A risky change is called Fast | Touched files set the lowest mode. It can only go up |
| Instructions hidden in files, emails or old records | "Text is not an order". Technical limits on tools are **not** built: open |
| Records in a public repository help an attacker | No details of open weaknesses in public. Details stay on the private board |
| The cost stops all work | Limits on agents and rounds |
| Nobody checks the records | `code-reviewer` checks the mode. An automatic check is **not** built: open |

The red team wanted Critical for every change under `supabase/`, `.github/` and `.claude/`. The lead chose Standard for additions and Critical where access,
sign-in or existing data are touched, as in the owner's own lists. Otherwise a new index would need six agents.

## Review of the text

A separate `code-reviewer` run read these documents and did not approve the first version: files missing in the path lists, and points of the owner's plan missing in 0002.
Both were corrected, with its smaller findings.

## Scores

Default weights. The totals of each agent:

| | product | architecture | backend | interface | security | quality | release | **Average** |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| X | 4.10 | 4.25 | 3.65 | 4.25 | 3.60 | 4.25 | 4.10 | **4.03** |
| Y, with the changes above | 7.35 | 7.90 | 7.20 | 7.65 | 7.35 | 7.35 | 7.35 | **7.45** |

## Consensus and dissent

Seven of seven, and the evaluator. Open dissent: the folder (evaluator), and the strictness of the path rule (red team).

## Decision and reason

Y. It gives the owner everything asked for, and leaves one place to look. These points of the owner's text meet an older rule:

| Owner's text of Jan 2 | Older rule | Now |
| --- | --- | --- |
| Agents for every meaningful decision | Tiny changes need no agent (owner, Dec 29) | Both hold: wording and questions need none, every code change gets a reviewer |
| Merge approved changes | Each merge needs the owner's own yes | The stricter one stays |
| Production gets the exact staging artifact | Vercel builds again on `main` | The same commit, checked on live afterwards |
| 18 roles | Ten agents | Roles are mapped. The text allows an agent several roles |
| Many standing documents | Three plan documents (owner, Jan 1, pull request #71) | Plans stay in those three. This page and the records are about process |
| Billing, leads, sales pipeline to be checked | Not in the code | Listed as missing in the [assessment](0002-assessment.md), not invented |

*Change when* three decisions were made with it and cost more than they found.

## Added on Jan 2, 2027, after an instruction of the owner

The page is named `DECISION_ENGINE.md`, `CLAUDE.md` names the organization, `/decide` runs the process, and every record says who really took part. No new vote was held for this: the owner
decided it. The same `code-reviewer` run read the addition and recommended approval after small fixes, which were made. `/decide` itself has not been tried yet.

## Evidence

The three rounds and both reviews ran on Jan 2, 2027. This one cost nine agents for the decision and one reviewer, in three rounds, far over the limit the process now sets: it was the first, and covered
the whole app. Skipped: a separate devil's advocate, the red team took that part, and the second debate round. Scores for each
criterion: [table](0001-0002-scores.csv). Not checked: how the process behaves in daily work.
