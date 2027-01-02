# 0004: COSIT limits tries to sign in with its own counter

| | |
| --- | --- |
| **Date, commit read** | Jan 2, 2027, `df11fd5` (`dev`) |
| **Mode** | Critical: it touches sign-in, and adds a function that people who are not signed in can call |
| **Decision** | A counter in COSIT's database, asked before each try, switched off until the owner switches it on (C1). A firewall rule (C3) is a separate step for the owner, a captcha (C2) a later decision |
| **Owner's approval** | **Given, Jan 2, 2027,** on a decision card in the project: a limit inside COSIT. The merge into `dev`: given the same day. Still pending, each on its own: the change on live, the key, the firewall rule |
| **Status** | Implemented, verified, merged into `dev` (#75), switched off. It was built before the owner's answer, because it does nothing until it is switched on and could be taken out again. Not on live |

## Problem

Record 0002 asks for abuse limits before anyone outside is invited. COSIT had none of its own for sign-in, sign-up, or resetting and changing a password.

## Options and independent votes

- **C1:** count in the database, by visitor and account.
- **C2:** a captcha from another supplier.
- **C3:** a rate limit in Vercel's firewall.
- **C4:** pass the visitor's address on to Supabase with a secret key.
- **C5:** count in the memory of each server.

Each voter worked alone in round 1. All three voted **C1, with C3 as the owner's step and C2 later**:

- `solution-architect`: no new supplier, and it can be tested here.
- `security-engineer`: only if outsiders cannot use the counter against someone else. Without that protection it scored C1 at 4.9.
- `devops-release-engineer`: C1 together with C3, because each covers what the other does not see.

## Who took part

| Run | Role | Rounds |
| --- | --- | --- |
| `solution-architect` | Voter, devil's advocate in round 2 | 2 |
| `security-engineer` | Voter | 2 |
| `devops-release-engineer` | Voter | 2 |
| `security-engineer`, another run | Red team | 1 |
| `solution-architect`, another run | Evaluator, proposed nothing | 1 |
| `security-engineer`, `code-reviewer`, `qa-engineer`, three other runs | Reviewed and tested the finished code | 2 |

The lead wrote the combined design and the code.

## Debate

| Open question | Settled |
| --- | --- |
| Protect the function with a proof from the server, or only hide the keys? | The proof. The database stores only its digest |
| Refuse when one account sees too many tries from everywhere? | No, only report it. Otherwise anyone could lock a person out |
| Do successful tries count? | Yes, all count. Simpler, and the limits leave room for it |
| A limit for all of COSIT together? | No. One flood would lock everyone out |
| What if counting fails? | The try goes on and the error is recorded |

## Evaluator

**Accept with changes.** It read the paths in the code and confirmed one locking behavior with a run. Required, and done: ask without the person's session, look before counting,
clean up last, report a busy account once, make a missing setup visible, a tested setup command, and reuse the existing places for errors. It did not have the red team's result.

## Red team

No Critical finding. These were answered in the design:

| Severity | Weakness | Answer |
| --- | --- | --- |
| High | The limit might not apply to a visitor who has a session | The check never uses the visitor's session |
| High | A limit per account could lock its owner out | What refuses always includes the place, except changing a password while signed in. The count per account only reports |
| Medium | Reports could drown real errors | One report per period |
| Medium | People behind one address could block each other | More room per address, and a refused try uses up nothing that others share |
| Medium | An unknown address could put everyone into one count | That count is skipped and the case recorded |
| Low | Cleaning up could slow sign-in | An index, and cleaning up as the last step |
| Low | Incomplete input was not clearly refused | Refused |

This limits guessing and **does not protect against everything**. What it does not cover is with the owner.

## Scores

Default weights.

| | architecture | security | release | **Average** |
| --- | ---: | ---: | ---: | ---: |
| **C1** | 7.25 | 7.6 (with C3) | 7.25 (7.65 with C3) | **7.4** |
| C2 | 6.70 | 6.1 | 6.25 | **6.4** |
| C3 | 6.85 | 6.9 | 6.70 | **6.8** |
| C4 | 5.90 | 5.1 | 5.10 | **5.4** |
| C5 | 4.95 | 4.3 | 4.60 | **4.6** |

The scores are judgement.

## Consensus and dissent

Three of three for C1. Differences about the numbers and the count per account were settled by the lead, as above. `security-engineer` had first asked for a limit for all of COSIT,
`solution-architect` for a hard limit of 50 an hour per account.

## Decision and reason

C1, because it needs no supplier and no secret that opens the database, keeps no readable address or email, and can be switched off with one statement.

| Try | From one place | For one account from one place |
| --- | --- | --- |
| Sign in | 30 in 15 minutes | 10 in 15 minutes |
| Sign up | 30 an hour | 5 an hour |
| Ask for a reset link | 10 an hour | 5 an hour |
| Set a password with a reset link | 20 an hour | |
| Change the password while signed in | | 10 in 15 minutes, from any place |

*Change when* people are refused who did nothing wrong, abuse gets through, or the owner chooses a captcha.

## Evidence

- Code: `20270102010000_auth_limits.sql`, `src/lib/auth-limit.ts`, `scripts/auth-limit-key.mjs`. Switching it on and off: [runbook](../RUNBOOK.md#limit-sign-in-tries).
- Tests: `auth_limits_test.sql`, `auth-limit.test.ts`, `auth-limits.mjs` in the browser. Security sent 600 tries over 60 connections against a limit of 10: exactly 10 got through.
- **Known, Low:** under very heavy load a try can rarely go uncounted. It is recorded.
- **Not checked:** real Vercel and Supabase, and the limits for sign-up, reset links and changing a password in a browser. This was not a security test by an outside company.
