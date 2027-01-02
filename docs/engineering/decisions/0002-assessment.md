# Assessment of COSIT, Jan 2, 2027

The evidence behind [0002](0002-order-of-work.md). Read at `9da8c59`, the version of `main`. A snapshot: it is not kept up to date.
What is live and next is in [PROJECT_STATUS.md](../../product/PROJECT_STATUS.md). Security points that are still open are named here only in general. Their details are with the owner.

## In short

**The core is strong and the operations around it are weak.** Jobs, several vendors per job, submissions with their own history, search and access rules are solid and well
tested. What is missing protects other people's data: regular backups, email from an own domain, account deletion, locked branches. Nobody found a Critical defect, and no way
for one person to reach another's records.

## What ran

| Check, Jan 2, 2027 | Result |
| --- | --- |
| `npm run lint`, `npm run typecheck`, `npm run build:test` | Pass |
| `npm run test:db` on Postgres 16 | Pass |
| `npm test` | **1 of 1,349 fails:** a test that expects the year in a date. #72 fixes it |
| `npm audit` | 2 moderate, both in development tools |
| Browser suites | Not run today. Green in CI on this commit on Dec 31, 2026. On a branch without #72 they failed on Jan 2, for the same reason |
| Unit tests at 7 other dates and time zones, in a copy | No further failure |
| Writes and reads as a stranger, a low role and signed out, on throwaway databases | Every attempt refused or without effect |
| Live site, live database, settings of Vercel, Supabase and Google | **Not checked** |

## What exists

| Area of the owner's list | In the code | On live |
| --- | --- | --- |
| Registration, login, password recovery | Yes | On. Email from an own domain is missing |
| Organizations, invitations, roles | Yes. Invitation links are copied by hand | Off |
| Customers | Companies and contacts | Personal side on, shared side off |
| Leads, sales pipeline | **No.** There are jobs and a pipeline of submissions. The PRD asks for no sales leads | |
| Communication history | Entries by hand, and Gmail headers | On. "Sync now" is not confirmed |
| Dashboards | Personal and organization | Personal on |
| Import and export | CSV of contacts, jobs, submissions; job import and full export | CSV on, the rest off |
| Billing | **No.** Only prices on the landing page. Finance for client invoices exists, switched off | |
| AI | **No,** and none is needed for the steps ahead | |
| Staging | The `test` branch, its preview and a separate test database | In use |

Acceptance criteria, by reading the code: 22 of 28 are supported and on live. AC-20, 21, 23 and 28 are partly met, AC-22 is built but switched off, AC-27 fails until #72.
`ROADMAP.md` still calls many of them "Draft".

## By area

| Area | Strong | Weak |
| --- | --- | --- |
| Architecture | One app, one database, clean border between `/app` and `/w`, careful link reader | No scheduled work, no outgoing email, no stored time zone, no way in for a Gmail add-on |
| Backend, database | Every action read starts with the access check. One active submission per job and vendor, also for eight saves at once | Edits of companies, contacts and jobs have no version check. Some links of sent submissions can still be lost (card 28) |
| Security | Row-level security on every table, no service-role key, encrypted Gmail tokens, strict CSP | Abuse limits, account deletion, a list of smaller hardening points |
| Quality | Real migrations and PostgREST in the tests, failures and double clicks covered | The access tests are not complete for every table. Connecting Gmail and the errors of sign-up have no unit test. CI has no schedule |
| Interface | Errors at the field, saved text kept, keyboard way for dragging, contrast of the main pairs passes AA | Start page ignores jobs and vendors, two lists of follow-ups, no vendor inside the submission form, typed text lost when the session ends |
| Product | The promise "one job, many vendors" works | No question at RTR for a second vendor, none across jobs of one client, a job does not show who sent it, "duplicates caught" cannot be counted |
| Release | Fixed versions in CI, trial and check scripts, separate test database | `main` and `test` not locked, backups by hand, live history and documents behind, monitoring runs less often than planned |

## Findings by priority

"Checked" means the lead or the evaluator confirmed it, not only the agent that found it.

| | Finding | Checked | Where |
| --- | --- | --- | --- |
| **High** | No regular backups. Two exist, both of Dec 29, 2026 | In the documents | Card 13 |
| **High** | CI is red for every branch without #72 | Yes | #72 |
| **High** | `main` and `test` are not locked. The repository is public, so the lock is available | Yes | Step 1 |
| **High** | Account deletion is promised, without a function or written steps | In the documents | Card 15 |
| Medium | By card 33, six database changes are on live but not in its history. Documents still say "draft" or "not applied" | On the card only, not on live | Card 33, #69 |
| Medium | Sent submissions can lose vendor or client in rare cases | Evaluator, by reading | Card 28 |
| Medium | Old forms of companies, contacts and jobs overwrite newer edits | No | Card 28 |
| Medium | Abuse limits and further hardening | In part | Details with the owner |
| Medium | Access tests are not complete | Evaluator, by reading | Step 2 |
| Medium | No question when a second vendor reaches a signed RTR | Yes | Step 4 |
| Medium | Two follow-up lists that disagree, and a start page that hides jobs | No | Steps 4, 7 |
| Low | Some expected cases are counted as errors | Evaluator, by reading | Step 2 |
| Low | Missing indexes and slower access rules. 7 ms against 0.5 ms at 46,000 submissions | Measured locally | Card 31, after the invitations |
| Low | CI tests Postgres 16, live runs 17 | In the files | Later |

## Cards and issues that look outdated

Read in the code, not tried in a browser. Confirm before closing.

- **Issue #5:** both points fixed. **Issue #6:** nearly all fixed. **Issue #7:** open are one follow-up list and notifications.
- **Card 23:** the message after disconnecting Gmail, the messages for our own database errors, and fixed versions of PostgREST and Postgres are done.
- **Card 27:** the sent date of a rejected prospect, the warning when editing a contact into a duplicate, and the default "Contract" are fixed on the personal side.
- **Card 28:** the old edit form and the old tab are refused for submissions on the personal side.

## Contradictions between documents

- Reminders: PRD 22.5 wants them outside the app before the invitations, decision 6 of the roadmap says inside first.
- Missing indexes: before the invitations on card 31, after them in the roadmap of #71.
- `DEVELOPMENT_PLAN.md` calls #60 to #64 open. They are merged.
- The landing page offers reminders for free and a calendar as part of Pro. No reminders are sent, and PRD 22.5 names no plan for the calendar.

## Branches

60 on GitHub, 49 of them with nothing that `main` lacks. With work of their own: #69, #71, #72, `claude/project-thread-z41rwb` (the eight live-test fixes), `fix/alpha-evaluation` (#9, never
merge), two old password reset branches and one closed package update. Nothing was deleted.

## Limits of this assessment

All agents use the same model family, so they share blind spots. Most findings come from reading code. It is not an outside security test, and no real user, phone,
screen reader, mailbox or load was part of it.
