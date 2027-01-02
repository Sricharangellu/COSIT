# 0005: "Was I already submitted?" is answered on the search page, across all jobs of a client

| | |
| --- | --- |
| **Date, commit read** | Jan 2, 2027, `dev` at `17066ec` merged into the branch of pull request 75 (`46c7c8b`) |
| **Mode** | Standard: a feature and business rules. No database change, no access change |
| **Decision** | A question on the search page that always gets an answer, the same answer above ordinary results when a whole name or reference ID fits, and a note on the page of a job (B + D). The rows are compared in the app |
| **Owner's approval** | The step itself: given on Jan 2, 2027 (record 0002, step 4). Pending: the merge |
| **Status** | Implemented. Not merged, not on live |

## Problem

PRD 22.5: "type a client name or reference ID and see who submitted you there, when and at what rate." The check so far (AC-04, AC-05) looks inside one job only. Two
vendors with two records of jobs at one client were never compared. Not part of this: the question when a second vendor reaches RTR, which waits for the owner, and the other
parts of step 4 (a vendor inside the submission form, the start page).

## Options and independent votes

- **A:** a page of its own. **B:** an answer on the search page. **C:** a filter on the submissions table.
- **D:** a note on the page of a job. **E:** a question before saving, also for other jobs of the client.
- Data: a database function, filters in the query, or reading the person's submissions and comparing them in the app.

Both voters chose **B + D, compared in the app**, without seeing each other's answer:

- `ux-designer`: search is one tap away on a phone. E would teach people to click past the warning that matters, because several jobs at one client are normal.
- `backend-engineer`: a new page needs a database change, because a test requires every page in `record_error()`. Query filters cannot match "REQ-123" to "req 123".

## Who took part

| Run | Role | Rounds |
| --- | --- | --- |
| `ux-designer` | Voter | 2 |
| `backend-engineer` | Voter | 2 |
| `solution-architect` | Evaluator, proposed nothing | 1 |
| `code-reviewer` | Reviewed the finished code | 2 |
| `qa-engineer` | Tested the finished code in a browser | 1 |

The lead wrote the merged design and the code. Of the ten agents, `product-manager`, `frontend-engineer`, `devops-release-engineer` and `technical-writer` did not take part.

## Debate

| Open question | Settled |
| --- | --- |
| Does every search answer, also with "no"? | No. "No submission for Rita" above a search for a recruiter is noise. An ordinary search speaks up for a whole name or reference ID, and otherwise shows a link that keeps the words. `ux-designer` wanted one line with the "no" there too |
| Is a part of a name a match? | Only "Maybe", with the saved name. `ux-designer` gave up "possible match", because the fact has to come first. `backend-engineer` gave up counting it as a match |
| What is "sent"? | A date sent, or a status that means it. `backend-engineer` found that older records can lack the date. A closed one without a date is "no date sent recorded", never "not sent" |

## Evaluator

**Accept with changes.** Confirmed in the code: no new page, only the personal workspace, stable paging. Required, and done: short names such as "EY", comparing in both directions, a vendor that
was deleted is not called a direct application, the recruiter, keeping the question while searching again, failures that stay inside their part, one reference ID at two clients
never merged, a name that is only a vendor, and a note that does not read every submission. Speed was open: see Evidence.

Not done as written: the name of a client is compared with more endings (LLP, Limited, Company) than `company_key()` in the database. Nothing is merged by it, a person looks at each match.

## Red team

Not part of Standard.

## Scores

Left out of the decision: after the debate one option remained. In round 1 `ux-designer` gave B + D 7.8 and A 7.4, `backend-engineer` 8.35 and 7.7.

## Consensus and dissent

Both voters and the evaluator agree. Dissent: `ux-designer` prefers that an ordinary search also says "no".

Risks that stay: abbreviations (a short form that shares no letters in a row with the full name) are not found, so every "no" asks to try other ways to write the name. What nobody recorded cannot be found, and the answer says so.

## Decision and reason

B + D. It answers the question during a call, ships without a database change of its own, and stops nobody. *Change when* people do not find it on the search page: then give it a page and a place in the
menu with the next database change.

It needs the view `submission_list` from `20261230200000_search_and_views.sql`.

## Evidence

- Code: `src/lib/submitted.ts`, `src/app/app/search/`, `src/app/app/_components/submitted-answer.tsx`.
- Tests: `src/lib/submitted.test.ts`, `tests/e2e/submitted.mjs`.
- Speed: 5,000 submissions, last page of 1,000, with the access rules: 12 ms in a local database.
- Code review, round 1: changes requested, one High (names with "&" got a false "no"). QA: accepted, one Medium (C# and C++ counted as one client). Both, and the Medium and Low findings, are
  corrected with tests, except two Low ones: a client name over 100 characters is only "maybe", and with text of double size the Submissions page scrolls 22 px sideways at 320 px.
- Runs on Jan 2, 2027: lint, typecheck, build, all unit tests, `npm run test:db`, and the browser suites `submitted`, `search`, `submission-page`, `filters`, `interface`, `phone`, `records`, `submissions`. Passed.
  `filters` stops when screenshots are switched on, and passes without them, as in CI.
- Not checked: the live database, real data, screen readers, browsers other than Chromium.
