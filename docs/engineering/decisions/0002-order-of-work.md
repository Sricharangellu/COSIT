# 0002: Order of work up to the first invitations

| | |
| --- | --- |
| **Date, commit read** | Jan 2, 2027, `9da8c59` |
| **Mode** | Standard, with a red team added because it decides what comes before other people's data. Nine agents took part, more than the limit of four, because it was based on an assessment of the whole app |
| **Decision** | Keep the goal and scope the owner set on Jan 1, 2027, and change the order: protect first, then double submissions, then jobs from vendor emails |
| **Owner's approval** | **Given, Jan 2, 2027,** on a decision card in the project: this order, without the early pilot. It replaces the order of Jan 1 in #71. Each merge, release and change on live still needs its own yes |
| **Status** | In progress: nothing of the list is released yet |

## Problem

On Jan 1 the owner listed nine steps before the first consultants are invited (`ROADMAP.md` in #71, PRD 22). The [assessment](0002-assessment.md) asked seven specialists
what should come first. Known ways to lose data stood at step 6, and the lock on `main` at step 7, after the largest new features.

## Options and independent votes

- **A:** the owner's order, unchanged.
- **B:** the same scope, with protections and double submissions before the new features.
- **C:** B up to step 4, then a pilot with 3 to 5 people. Changes PRD 22.2.

In round 1 each agent named its own first five, without seeing the others or the options:

| Agent | First | Then |
| --- | --- | --- |
| `product-manager` | True baseline (#72, records, locks) | Safe data, double submissions, stop losing work, vendor on the job. Then a pilot |
| `solution-architect` | #72, records, monitoring | Job with its sender, email parser, account deletion, add-on |
| `backend-engineer` | Regular backups | Keep what was sent, version checks, policies and indexes, small fixes |
| `ux-designer` | First-run path | One follow-up list, "Was I already submitted?", return after login, deletion and privacy |
| `security-engineer` | Owner's account settings and locks | Backups, abuse limits, account deletion, hardening |
| `qa-engineer` | #72 | Access tests, tests of Gmail and sign-up, real email, deletion |
| `devops-release-engineer` | #72 | Visibility and locks, release record, backups, monitoring |

## Who took part

The same seven voters, red team and evaluator as in [0001](0001-decision-process.md#who-took-part). The voters had first assessed the whole app, each alone.

## Debate

One round. **All seven then chose B, each with conditions.**

- `product-manager` moved from C to B: steps 1 to 4 are the same, and the owner decided about invitations a day earlier.
- `ux-designer` put data loss before the first-run path. `solution-architect` put it before the job's sender.
- `backend-engineer` lowered its own finding, the vendor lost while a submission is sent, from High to Medium: one person has to do both at the same moment.
- `security-engineer` lowered a monitoring finding: the runbook already names it as accepted.
- Speed of the access rules and missing indexes moved behind the invitations: measured at 7 ms with 46,000 submissions.

## Evaluator

A separate `solution-architect` run read the code for six main claims. Confirmed, with lower severity than first stated: the vendor lost while sending, one point of the monitoring.
Confirmed: no question when a second vendor gets a signed RTR, some access rules without a test, expected cases counted as errors. Overstated: "a job cannot
record its sender", because an unsent submission already links job, vendor and recruiter.
**A: reject as written. B: accept with changes. C: reject now, offer it to the owner.** The changes are in the list below.

## Red team

| Weakness of B | Answer |
| --- | --- |
| Domain, email and two-step sign-in were not named | In step 1, and a gate before any invitation |
| New database changes before live and files agree | No new change on live before card 33 is closed |
| No fresh backup before a change on live | A gate: backup, restored once into a separate project |
| The 18-month deletion would be promised before it works | Published when it works |
| Switching on the job search was forgotten | In step 3 |
| Another session works on the same files | `claude/project-thread-z41rwb` is reviewed and merged first |
| Locking in a way that blocks the owner or Vercel | Require a pull request and green CI. No approving review, no linear history |

## Scores

Default weights. B and C as corrected.

| | product | architecture | backend | interface | security | quality | release | **Average** |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 5.05 | 5.55 | 5.40 | 5.15 | 4.65 | 5.30 | 4.80 | **5.13** |
| B | 7.10 | 8.00 | 7.35 | 7.80 | 7.65 | 7.75 | 7.65 | **7.61** |
| C | 7.25 | 7.30 | 6.90 | 6.95 | 6.95 | 7.05 | 6.75 | **7.02** |

The scores are judgement. No user numbers exist, and nobody measured the load of an option.

## Consensus and dissent

Seven of seven vote for B. **Dissent:** `product-manager` scores C slightly higher (7.25 to 7.10), because feedback comes earlier. Nearly all name the same risk of B: eight
steps before anyone outside uses COSIT, and a start that waits for the owner.

## Decision and reason

B, in this order. Each step is a closed list and ends with evidence, not with a feeling.

| Step | Work | Card, PRD | Ends when |
| --- | --- | --- | --- |
| **1. Baseline** | Merge #72. Review and merge the eight live-test fixes. Owner: lock `main` and `test`, backup and restore test, mark the six database versions, two-step sign-in, secret scanning and push protection on GitHub, Supabase with daily backups and a monthly restore test, start domain and email. Once the domain stands: start Google's check of the Gmail permission | 2, 5, 8, 13, 33 | CI is green on `dev`, live and files agree, a restore worked |
| **2. Protect what people save** | Complete the access tests for every table. Keep vendor and client of what was sent. Old forms of companies, contacts and jobs no longer overwrite. A stronger password rule and limits on sign-in and sign-up. More reliable monitoring | 23, 28, 31; AC-25, 26 | Each has a test that failed before |
| **3. Promises to people** | Delete one's own account. Privacy page matches the code. Then switch the job search on | 15, 16, 24; PRD 14 | A deleted account leaves nothing, tested |
| **4. Never submitted twice** | "Was I already submitted?" by client and across jobs. A question when a second vendor reaches RTR. Add a vendor inside the submission form. The start page for new people | PRD 5, 22.5; AC-04, 05 | A new person gets from sign-up to a first submission on a phone |
| **5. Jobs from vendor emails** | A job saved with its vendor and recruiter. Paste an email. The page of suggestions | 26; PRD 22.4 | Nothing is saved before the person confirms |
| **6. Gmail add-on** | One private way in, for the add-on only | PRD 22.4 | The owner's yes, and Google's approval |
| **7. Follow-up** | One list of what is due, return to the page after login, reminders, vendor relationship, calendar, the three counts, deletion after 18 months | PRD 10, 22.3, 22.5; AC-20 | The counts run before the first invitation |
| **8. Ready to invite** | Remaining bugs, fewer plan documents, live changes through CI. Then 10 to 20 consultants | 27, 28, 31; PRD 22.2 | The gates below hold |

Only three things block new database changes on live: the backup with a restore, card 33, and the lock. The rest of step 1 runs beside step 2.

**Gates before anyone outside is invited:** regular backups with a tested restore, email from the owner's domain, two-step sign-in on the owner's accounts, locked `main`, abuse limits, tested account
deletion, a privacy page that matches, and no AI session connected to real records.

**Not now:** the company side, billing, AI, inbox scanning, a public API, native apps, a new hosting setup.

### Only the owner can answer

1. This order instead of the one of Jan 1? **Yes, Jan 2, 2027.**
2. After step 4, may 3 to 5 consultants start early? **Not chosen, Jan 2, 2027.** PRD 22.2 stays.
3. Should COSIT already ask when a second vendor reaches RTR? It extends decision 2 of the roadmap. *Recommended: yes, never block.*
4. One private entry point for the add-on, next to "no public API yet"? *Recommended: yes, decided before step 6, in Critical mode.*

*Change when* a consultant's use shows that another order helps more, or a gate takes so long that the work beside it runs out.

## Evidence

[Assessment](0002-assessment.md). [Scores for each criterion](0001-0002-scores.csv). PRD section 22 is in #71, which should be merged before this. Pull requests #69, #71, #72. The eight live-test fixes are #73.
