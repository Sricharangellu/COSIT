# Modules reach each other only through what they open, and CI checks it

| | |
| --- | --- |
| **Date, commit read** | Jan 2, 2027, `2f2abdc` |
| **Mode** | Standard: a new check and permanent rules, easy to undo, no change to the database or to what people see |
| **Decision** | One module map and one small script of our own in CI. Crossings that exist today are listed, and the list can only shrink |
| **Owner's approval** | The owner asked for the check (Jan 2, 2027, project thread). The merge is pending |
| **Status** | Implemented, not merged |

## Problem
The owner wants each module to own its tables, used only through its public interface and enforced in CI. Until now nothing stopped a page from querying any table. No PRD criterion changes.

## Options and independent votes
- **A.** A script of our own that reads the code.
- **B.** An ESLint rule of our own with one module map and an exact list of today's crossings, next to a scan in the tests.
- **C.** A ready-made package for import boundaries. It does not see tables, and it is a new dependency.
- **D.** Move files and tables into folders and database schemas first. Large and risky while other pull requests are open.

`solution-architect`: B. A list per file, files without a module must fail. `backend-engineer`: B. Joins only along declared pairs of modules, stale lines must fail.

## Who took part
Lead. `solution-architect` and `backend-engineer` voted separately, one round each. A second `solution-architect` run, which had proposed nothing, was the evaluator. `code-reviewer` and
`security-engineer` read the finished change.

## Debate
No round was held, because both votes agreed on the option. They differed on joins: allow and report them, or only along declared pairs. The lead chose declared pairs.
The lead then left the votes in one point: the scan alone, without the ESLint rule (between A and B). Both voters wanted the scan anyway, no comment can switch it off, and there is one mechanism
to maintain. The price is no warning in the editor.

## Evaluator
Accept with changes; found the departure justified. Asked for: the list compared line by line instead of by length, correct advice for migrations, more forms of joins, and the gaps written down. All done.

## Red team
Not part of Standard.

## Scores
Skipped, one option left.

## Consensus and dissent
Both voters agreed on B. The architect wanted imports checked later; they are checked now, because the owner asked for it. Risk that stays: the map can be widened in a pull request, and only the review catches that.

## Decision and reason
A rule in a document can be missed, and a failing check cannot. Listing today's crossings allows that without rewriting working code. What would change it: many false alarms, or people who write code
in an editor and want the warning there.

What the owner's other points mean for COSIT today:

| Point | Today |
| --- | --- |
| Stateless, shared sessions | True already: the session is in the cookie, the rest in the database. No session store needed |
| Job queue | Nothing in the code needs one yet. Decide with the first feature that sends email or calls AI |
| Two copies in staging with a load test | Measured on a local machine only. The hosted test environment is open |
| Review by hand | Now a rule in `CLAUDE.md` |
| Extract a service | No. Nothing measured asks for it |

## Evidence
`npm run boundaries`: 11 tests pass, 101 crossings left (121 before the shared helper `all()` moved to `src/lib/query.ts` and the action helpers were opened). Reviewers' findings and results of the
full gate: in the pull request. Not checked: the hosted test environment.
