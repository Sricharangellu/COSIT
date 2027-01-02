# 0003: A sent submission keeps its vendor and client, and an old form never overwrites a newer edit

| | |
| --- | --- |
| **Date, commit read** | Jan 2, 2027, `df11fd5` (`dev`) |
| **Mode** | Standard: a database addition and business rules. It changes no access rule |
| **Decision** | The database refuses to delete a company that a sent submission needs (A1). An edit form is refused only for fields that changed elsewhere since it was opened (B2) |
| **Owner's approval** | The goal: given, Jan 2, 2027 (step 2 of record 0002). The merge into `dev`: given, Jan 2, 2027. The change on live: pending |
| **Status** | Implemented, verified, merged into `dev` (#75). Not on live |

## Problem

Part of "Protect what people save" in record 0002, AC-25 and AC-26.

- **A.** Deleting a company emptied the field on submissions and jobs. The app checked the vendor, not the client, and its check could be overtaken by a save at the same moment.
- **B.** Edit forms of companies, contacts, job details and requirements saved every field as it was when the form was opened.

## Options and independent votes

| A: vendor and client | B: old forms |
| --- | --- |
| **A1** the database refuses the deletion | **B1** compare the time of the last change |
| **A2** copy the names onto the submission, allow the deletion | **B2** compare only the fields of this form |
| **A3** check in the app only | **B3** B1 for companies and jobs, B2 for contacts |
| | **B4** a version number that only edits raise |

Each voter worked alone in round 1. All three voted **A1 and B2**:

- `backend-engineer`: only the database sees two saves at the same moment. Gmail sync changes a contact's time without an edit, so B1 would refuse for nothing.
- `solution-architect`: the recruiter of a sent submission is already protected this way, so A1 adds no new idea.
- `security-engineer`: a check in the app is not a boundary. B2 sends fingerprints, no values.

## Who took part

| Run | Role | Rounds |
| --- | --- | --- |
| `backend-engineer` | Voter | 2 |
| `solution-architect` | Voter | 2 |
| `security-engineer` | Voter | 2 |
| `solution-architect`, another run | Evaluator, proposed nothing | 1 |
| `security-engineer`, `code-reviewer`, `qa-engineer`, three other runs | Reviewed and tested the finished code | 2 |

The lead wrote the combined design and the code. Missing at the decision: `ux-designer` and `frontend-engineer`.

## Debate

- **Organizations too?** All agreed on all workspaces for companies. `backend-engineer` also wanted to widen the rule for recruiters to organizations. The other two objected: an
  existing test expects that an organization may delete one. It stays as it is.
- **Against B2:** it is a second way next to the version check of submissions, and a field that someone forgets to list would be unprotected. Answer: a form that does not send a fingerprint for
  every field it writes is refused.

## Evaluator

**A: accept with changes.** It ran a prototype: deletion was refused, also with a sending or a change of client at the same moment, and deleting accounts and workspaces
still worked. Required: an index on the client of a job, and one older test updated because the refusal has a new code, with a new case that keeps the old meaning.

**B: change required.** False refusals of B1 confirmed in code. Required: show the newer value in each field, name the fields in the message, treat line breaks alike, and a browser
test with two tabs.

## Red team

Not part of Standard.

## Scores

Default weights.

| | backend | architecture | security | **Average** |
| --- | ---: | ---: | ---: | ---: |
| **A1** | 8.3 | 8.60 | 8.6 | **8.5** |
| A2 | 6.35 | 6.30 | 6.2 | **6.3** |
| A3 | 5.35 | 5.85 | 5.5 | **5.6** |
| B1 | 6.85 | 7.05 | 7.5 | **7.1** |
| **B2** | 8.1 | 8.20 | 8.4 | **8.2** |
| B3 | 6.5 | 7.00 | 7.6 | **7.0** |
| B4 | 6.7 | 7.35 | 7.4 | **7.2** |

The scores are judgement.

## Consensus and dissent

Three of three for A1 and B2. Dissent: `backend-engineer` on recruiters in organizations, above.

## Decision and reason

- **A1** in every workspace, and a check in the app first, so that the page can say why before anyone presses a button. Changing the client of a job by hand stays possible: that corrects a mistake.
- **B2.** After a refusal the typed text stays in its field and the newer text is shown beside the form. Saving again replaces it knowingly.

**Changed after the review of the code.** The evaluator's way to show newer values was built first. The reviewers showed that it could drop text typed while a page refreshed, and
the keyboard focus. It was replaced by `seen-field.tsx`. The evaluator did not see that version. The code reviewer, security and QA did.

*Change when* companies can be merged, or another form edits the same records: then it needs the same check.

## Evidence

- Code: `20270102000000_keep_sent_companies.sql`, `company-actions.ts`, `src/lib/seen.ts`, `seen-field.tsx`.
- Tests: `kept_companies_test.sql`, three races in `scripts/test-db.sh`, `seen.test.ts`, two-tab parts in `records.mjs`. The race test was seen to fail without the locks.
- `code-reviewer` ran 600,000 random sequences against the form part: nothing newer overwritten unseen, no typed text lost. QA: all 28 browser suites passed on `e0ca75d`.
- After the merge into `dev`, measured with 1,000,000 invented jobs and as many submissions: deleting a company read every submission, about 130 ms. An index on the vendor and a
  rewritten question bring it to a few milliseconds. Creating both indexes blocks saving jobs and submissions for less than a second at that size.
- **Known, Low:** a deletion refused at the very moment a submission is sent can still unlink shared notes from the company, as before. Typing the old text back while a save runs, or after a refusal, counts as
  "not touched".
- **Not checked:** browsers other than Chromium, screen readers, real Supabase or Vercel.
