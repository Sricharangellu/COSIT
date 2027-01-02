# People delete their own account at once, unless a company is involved

| | |
| --- | --- |
| **Date, commit read** | Jan 2, 2027, `46c7c8b` (pull request #75, on top of `dev`) |
| **Mode** | Critical: it deletes people's data for good |
| **Decision** | A button on Settings. With the password, a database function deletes the account in one step (A). Whoever is or was in an organization, or is named in a commission, is sent to support (O1) |
| **Owner's approval** | **Given** for the design, without a way back, on Jan 2, 2027, on a decision card in the project. Still pending, each on its own: the merge, the try on the test project, the change on live |
| **Status** | Implemented and verified locally. Not merged, not on the test project, not on live |

## Problem

PRD section 14 asks for account and data deletion. The privacy page promises it within 30 days by email, but there was no button and there were no written steps.
[ACCOUNT_SECURITY.md](../../architecture/ACCOUNT_SECURITY.md#6-delete-my-account) has a full design, which waits for the owner's rules about finance records,
commission and the log of companies. None of these exist in the workspace of one person.

## Options and independent votes

- **A:** a button. The server opens a new session with the typed password, and a database function that checks this deletes the account.
- **B:** a button, and Supabase's admin interface with a service-role key.
- **C:** a waiting time of some days with a way back, then a job deletes.
- **D:** written steps for the owner, no button.
- **O1:** refuse people with a company. **O2:** the full design, which also deletes organizations where the person is alone.

Each voter worked alone in round 1. All three voted **A with O1**:

- `solution-architect`: the database already deletes everything personal with the account. Only after a real deletion on the test project.
- `security-engineer`: B's key would open everyone's data. C's "closed" cannot be enforced yet.
- `backend-engineer`: tried it in a local database, and found that the planned order of locks deadlocks with a normal save in another tab.

## Who took part

| Run | Role | Rounds |
| --- | --- | --- |
| `solution-architect` | Voter, devil's advocate in round 2 | 2 |
| `security-engineer` | Voter | 2 |
| `backend-engineer` | Voter | 2 |
| `security-engineer`, another run | Red team | 1 |
| `solution-architect`, another run | Evaluator, proposed nothing | 1 |
| `security-engineer`, `code-reviewer`, `qa-engineer`, three other runs | Reviewed and tested the finished code | 1 (security), 2 (code), 2 (QA). The code reviewer role ran once more, as a new run, for the merge with `dev` |

The lead wrote the combined design and the code. No `product-manager` or `ux-designer` took part. That is nine runs, all of the same model.

## Debate

| Objection | Answer |
| --- | --- |
| Nobody can undo it, and no email warns the person | True, and accepted by the owner. C helps only people who notice, and COSIT has no email service of its own, no job and no way to close an account everywhere. Look at C again when these exist |
| A session opened with the password in the last two minutes can delete without typing it again | True. Such a session can read and delete most records anyway |
| Lock the person first, or the workspace? | The workspace, after the trial run. Both who wanted the other order agreed. A rare deadlock stays possible and undoes one side as a whole |
| The Gmail token is lost if the answer is lost | It is read before, and returned by the function too. Google is told only after the deletion |

## Evaluator

**Accept with changes**, all done: lead with support in refusals, a budget of time for checking, deleting and telling Google, a separate answer for people with a second sign-in step, an own place in
the error log, a privacy page without "Disconnect Gmail first", and honest words about the locks. It found that the open rules do not block this version, but that the owner has
to lift the gate "4 only after the open rules" by name. The owner did so for personal accounts.

## Red team

No Critical finding, and no way to delete someone else's account.

| Severity | Weakness in the design | Answer |
| --- | --- | --- |
| High with companies, Low at launch | Leaving a company and then deleting the account empties who did what in its log | Everyone whose actions are in the log of an organization is refused |
| Medium | The time limits did not fit into the 60 seconds of the page | 20 seconds for the database, 25 for its answer, 8 for sign-in, 10 for Google |
| Medium | Supabase may keep sign-in records after a deletion | The privacy page says so. To be checked on the test project |
| Medium | The right to lock a row of `auth.users` was not confirmed | It was, on Dec 28, 2026. The steps before the release check it again |
| Low | Messages without a way out, a link that claims a deletion | Support is named; the login page says "If you just deleted your account" |

## Scores

Default weights.

| | architecture | security | backend | **Average** |
| --- | ---: | ---: | ---: | ---: |
| **A** | 8.45 | 8.05 | 7.95 | **8.15** |
| B | 5.75 | 5.65 | 5.35 | **5.58** |
| C | 5.60 | 5.15 | 4.95 | **5.23** |
| D | 6.10 | 5.05 | 5.55 | **5.57** |

The scores are judgement.

## Consensus and dissent

Three of three for A with O1, in both rounds. Optional and left out: a proof from COSIT's server, as sign-in limits use. It would stop direct calls of the function, but
make deletion depend on a setting.

## Decision and reason

A with O1, because it needs no key that opens everyone's data, deletes everything or nothing, and touches none of the rules that are still open.

*Change when* organizations open to people (O2, with a new order of locks), COSIT sends its own emails (a warning, or C), or the rules for finance, commission and logs are settled.

## Evidence

- Code: `20270102020000_delete_my_account.sql`, `deleteAccount` in `src/app/app/account-actions.ts`, the card on Settings. Requests by email and the steps before the release:
  [runbook](../RUNBOOK.md#delete-an-account-on-request).
- Tests: `delete_account_test.sql` searches every table for what is left. `test-db.sh` has eight cases with two connections. `account-actions.test.ts`, and `account.mjs` in the browser.
- QA broke the function in 27 ways. 18 were noticed. Of the other 9, 5 did no harm, 2 showed a missing test, which was added, and 2 stay untested: without the time limit, and with
  the other order of locks.
- Speed, measured locally: 3.5 seconds for one person with 6,000 each of companies, contacts, jobs, sent submissions and tasks. 0.2 seconds for one of 1,000 people with 200 of each,
  which is 200,000 rows in each table. The migration only creates functions, so it locks no table.
- **Not checked:** hosted Supabase (its tokens, rights, time limit and own records), a real answer from Google, large resume files. This was not a security test by an outside company, and
  no lawyer has read the privacy page.
