# COSIT — End-to-end development plan

**Status:** Proposed for owner approval.  
**Planning basis:** PRD 1.0, the approved order in [ROADMAP.md](ROADMAP.md) and its [pending draft updates](https://github.com/Sricharangellu/COSIT/blob/feat/submission-workflows/docs/product/ROADMAP.md), [PROJECT_STATUS.md](PROJECT_STATUS.md), [EDD.md](../architecture/EDD.md), [DESIGN_SYSTEM.md](../engineering/DESIGN_SYSTEM.md), [CLAUDE.md](../../CLAUDE.md), and the open pull requests.  
**Planning method:** Dependency-based milestones. No fixed dates or duration estimates. This document is an execution plan, not a replacement for the PRD or a claim that features are live.

## 1. Product objective

Build COSIT into a reliable career-management and staffing operations platform.

- **Personal workspace first:** capture opportunities, track one real job through many vendors, manage each submission independently, organize recruiters, plan follow-ups, track interviews, compare resumes, and make evidence-based decisions.
- **Staffing workspace second:** shared CRM, recruiting, candidate approvals, placements and financial records, with separate role and tenant boundaries. Keep it off until its acceptance gate passes.
- **AI-native expansion:** add explainable, permission-scoped assistance after core workflows are reliable. The application must remain usable without AI.
- **One source of truth:** retain distinct job, vendor, recruiter, submission, task, event, resume and workspace records. Do not duplicate jobs to represent separate vendor submissions.
- **Architecture:** retain the existing Next.js/TypeScript, Supabase/PostgreSQL, Zod and Vercel stack and modular monolith. Add infrastructure or dependencies only for a demonstrated need and after approval.

Do not turn COSIT into a wholesale ERP. The enterprise engineering documents supply development standards, not unrelated product scope.

## 2. Baseline and execution order

Snapshot: Dec 30, 2026, Dallas time. Pull request status is a snapshot; check the current head, checks and conflicts before each merge.

| Work | Evidence | State and next action |
| --- | --- | --- |
| Personal CRM, Gmail suggestions, monitoring, date filter | Production after #59; verify against actual live deployment and migration history | Live; smoke test on phone and desktop. |
| Submission data integrity and history | [#60](https://github.com/Sricharangellu/COSIT/pull/60) | Draft; app and database/browser checks passed. Owner review before merge into dev. |
| Submission pages, pipeline, global search, saved views, capture, vendors | [#61](https://github.com/Sricharangellu/COSIT/pull/61) | Draft based on #60; app passed, database job failed on a vendor browser assertion. Not releasable yet. |
| Shared accessible interface | [#62](https://github.com/Sricharangellu/COSIT/pull/62) | Draft; app and database/browser checks passed. Review combined layouts after integration. |
| Precise vendor browser assertion | [#63](https://github.com/Sricharangellu/COSIT/pull/63) | Draft targeting #61's feature branch. App passed. Browser advanced past the original assertion but failed on archived vendor history (vendors.mjs:267). Investigate and correct before merge. |
| Gmail contact review workspace | [#64](https://github.com/Sricharangellu/COSIT/pull/64) | Draft; app and database/browser checks passed. No extra Gmail access. |
| Job discovery, Today, scores, resume files, full personal data export | Existing code behind COSIT_JOB_SEARCH | Off; migration trial, reviewed re-reading of descriptions, privacy and browser gates needed before enablement. |
| Organizations, recruiting and finance | Existing code behind COSIT_COMPANIES | Off; organization-specific release plan needed. |
| Follow-up reminders, vendor analytics, resume evidence, account deletion, AI | Roadmap gaps | Not complete; build in dependency order. |

### Immediate integration sequence

1. Check #60 through #64 against their latest heads. Do not treat a passing app job as a passing browser/database job.
2. Review #60 and owner decisions on duplicate submissions, stages and history. Merge into dev only on explicit approval.
3. Investigate #63's failed archive/history assertion. Determine whether the defect is in the behavior or test, preserve the history acceptance criterion, and rerun checks. If green and approved, merge it into #61's feature branch, then retarget #61 to dev after #60 is merged. Re-run #61 checks; resolve any remaining failures.
4. Integrate #62 and #64 through dev once reviewed and approved. Resolve overlapping CSS, changelog and Gmail component changes without dropping either feature. Never merge an old green head without rechecking the combined code.
5. Close roadmap decision 13: re-reading a description produces an editable draft. The saved requirements and score change only after a separate save. Reject the stale one-click write path.
6. Follow [the submission release plan on the draft workflow branch](https://github.com/Sricharangellu/COSIT/blob/feat/submission-workflows/docs/releases/draft-submissions-table.md) and [branch flow](../BRANCHING.md). Run all six pending migrations in a throwaway database and trial the exact release script. Compare the real schema read-only. Obtain a backup and test restoration. Apply the approved database changes before app release, with the flags off.
7. Promote dev to test and validate the preview. Get separate approval for test to main, smoke test production, then separately approve switching on the job search. Never change live data or settings to make a test pass.

## 3. Milestones and gates

Each milestone has an objective, dependencies, deliverables and a pass/fail exit gate. D-numbers are work breakdown identifiers for this plan, not replacements for the existing Trello task IDs or PRD phase numbers. Finish the earliest unblocked critical work first. Independent tasks may run in parallel.

| ID | Milestone | Accountable role | Depends on | PRD / acceptance | Exit gate |
| --- | --- | --- | --- | --- | --- |
| D00 | Reconcile and secure release baseline | Release engineer | None | 14, 17; AC-25, 27, 28 | Current repo, database, flags, backups, CI and branch status recorded. Recovery path rehearsed. |
| D01 | Data integrity and account safety | Backend engineer | D00 | 2, 5, 14; AC-01–07, 10, 25, 26 | Submission uniqueness, concurrent saves, audited exceptions, tenant isolation and account privacy pass. |
| D02 | Complete personal job workflows | Product manager | D01 | 3–6, 9; AC-08–13, 19 | Capture, review, vendor/recruiter management and end-to-end submission lifecycle work. |
| D03 | Unified user interface and productivity | UX designer | D02 for dependent changes; independent UI work may start earlier | 7, 8, 16; AC-14–18, 27 | Desktop/mobile navigation, searchable lists, saved views, board, bulk operations, dashboard and forms pass acceptance. |
| D04 | Personal beta release and operational readiness | Release engineer | D00–D03 | 14, 16–21; AC-25, 27, 28 | Approved migration and release, verified export, email setup, privacy controls and smoke tests. |
| D05 | Tracking, notifications and analytics | Product manager | D02–D04 | 10, 11; AC-20–22 | Follow-ups, RTR, interviews, analytics and documented calculations match source records. |
| D06 | Resume evidence and job matching | Backend engineer | D04, D05 | 12; AC-23, 24 | Every suggested match is linked to exact confirmed evidence; unknowns remain unknown. |
| D07 | Billing and commercial readiness | Product manager | D04; charging only after the commercial gate | 20, 21.5–21.6; AC-27, 28 | Entitlements, payment lifecycle, failure recovery, privacy and owner-approved pricing pass in sandbox. |
| D08 | Staffing workspace pilot | Solution architect | D01, D04 | 14, 21.1–21.4; AC-25, 26 | Shared CRM, recruiting and finance pass role, approval, calculation and isolation checks. |
| D09 | Modular integrations and capture | Integration engineer | D04, D05; organization integrations need D08 | 15; AC-08, 20, 25 | Authorized read/write permissions, retries, disconnect and failure behavior verified. |
| D10 | AI foundation, evaluation and governance | Security engineer | D01, D04, D06; organization AI requires D08; budget and provider approval, billing strategy from D07 | 13, 14; AC-24–28 | Provider off by default; strict authorization, allowed data, budgets, versioned evaluations and abstention tested. |
| D11 | AI-assisted workflows and controlled automation | AI engineer | D10 | 13, 15; AC-08, 20, 23–26 | Grounded summaries and drafts with evidence; human review; no unauthorized action, financial write or fabricated experience. |
| D12 | Commercial launch, reliability and continuous improvement | Owner / release engineer | All launch-required gates; expansion modules can remain off by explicit decision | 17–20; AC-01–28 | Release checklist, rollback, telemetry, accessibility, support and ownership verified. |

## 4. Deliverables by milestone

### D00 — Release baseline and engineering controls

- Read the PRD, roadmap, project status, release notes and code. Resolve stale documentation using observed evidence, not guesses.
- Verify environments: local development/throwaway DB, dev preview, test release candidate, production main. Use environment-specific configuration and feature flags.
- Set up repeatable backup/restore and migration rehearsal; record last restore evidence. Keep credentials out of logs and issues.
- Verify lint, type checking, unit, SQL/RLS, browser suites and dependency checks; identify the real cause of a failure before fixing it.
- Retain private workspace separation, monitoring and support paths. Add no sensitive user data to telemetry.

### D01 — Integrity, security and personal data

- Integrate #60: one active job-vendor submission by default; concurrent-write protection; explicit exception reason and immutable history. Multiple legitimate vendors remain separate.
- Confirm what active, hired, rejected and withdrawn mean; preserve historical source and recruiter association.
- Run tests as the owner, another person, another workspace, unauthorized roles and signed-out/anon for every affected boundary.
- Complete account deletion, documented retention, export and revocable integrations under [ACCOUNT_SECURITY.md](../architecture/ACCOUNT_SECURITY.md). Destructive behavior needs a reviewed design, confirmation and independent security testing.
- No person or AI can bypass candidate checks, approval, role rules or locked financial calculations.

### D02 — Complete the personal journey

- Job intake: manual, accessible URL capture where permitted, paste, duplicate warning and editable review. Never invent employer, title, rate, skills or dates; no unauthorized scraping or login bypass.
- Job detail: canonical opportunity, source, end client (unknown allowed), required/preferred skills, distinct vendor submissions.
- Submission detail: vendor/recruiter, stage, RTR, rate, next action, interviews, follow-up, independent timeline.
- Vendor and recruiter profiles: history, relationship, contacts, archive, reassignment without rewriting historic submissions.
- Validate one job through multiple vendors, duplicate exceptions, ordinary closure, multiple interview events, and review-before-save with invented test data.

### D03 — Unified UI/UX and productivity

- **Design system:** use current COSIT components and indigo/slate palette, legible type, spacing, focus, clear control states and meaningful status colors. Preserve brand; no new UI library needed.
- **Navigation:** use the #61 desktop sidebar, mobile primary actions/menu and global search. Clearly distinguish Jobs from Submissions. Keep feature-flagged modules out of menus when off.
- **Dashboard:** live counts link to the exact filtered records, highest-priority tasks and interview/RTR warnings first. No misleading empty or zero state. Add quick actions only for proven daily workflows.
- **Lists and pipeline:** one shared query/filter model, combined filters, sorting, paging, saved views, meaningful counts, clear chips, accessible row actions, mouse drag and keyboard/touch move; keep URL navigation and back behavior predictable. Custom column settings and stages only after a clear semantics design.
- **Forms and detail pages:** useful defaults, inline validation, required labels, preserved input on errors, explicit save, cancel/back, destructive confirmation, and success feedback. Long content wraps; loading/error/empty states are distinct.
- **CRM and Gmail:** use #64 local search, sender type, progress and skip/restore; no extra inbox reads or auto-save. Make scan vs sync status and plan access explicit; reconcile issues #5–#7 with current code, not just old screenshots.
- **Accessibility:** prove keyboard traversal, focus management, screen-reader labels, contrast, 44px standard touch controls, no unintended horizontal scrolling at 360/390/768/1280px. Review browser matrix (Chromium, Firefox, Safari where available) and real phone. Target WCAG 2.2 AA; do not claim certification or full compliance without audit.
- Get owner approval of a prototype before any major redesign; capture before/after screenshots of key flows and responsive states. Review actual data-dense screens with safe invented fixtures (0, 1, 20+, 1,000+ records). A pretty screenshot is not functional acceptance.

### D04 — Stable personal release

- Preserve the private beta until domain, transactional email, support address, outside-account sign-up and Gmail consent constraints are verified.
- Verify no data loss through database-first migration and previous-client compatibility. Recheck dev/test/main and latest release notes.
- Enable COSIT_JOB_SEARCH only after the six migration gate, decision 13, privacy and all feature-specific tests. Perform live smoke tests on a non-sensitive authorized test account.
- Verify personal export and account deletion flow; document retention, support and recovery.
- Collect opt-in product feedback without exposing email content. Resolve the initial beta/commercial acceptance conflict before charging.

### D05 — Follow-ups, RTR, interviews and analytics

- Central follow-up queue by date, stage, contact and vendor; overdue and stale indicators; completed event history; rescheduling and notification preferences.
- In-app reminders first. Email only after service/domain approval and consent; no silent messaging.
- Calendar views and time zone correctness. Upcoming interviews and changes must reflect recorded data.
- Vendor/recruiter effectiveness: submissions, actual responses, interviews, offers, outcomes, response time and follow-up performance. Show denominator, time range, records behind a number and export.
- Exclude missing outcomes from outcome rates; do not count waiting as rejection. Test boundary dates, zero denominators, reopened/withdrawn records, multiple vendors and incomplete history. Never generate financial metrics from AI estimates.

### D06 — Resume evidence and matching

- Use existing versioned resume files and confirmed profile facts, preserve exact history and the version sent for each submission.
- Compare job requirements against the exact resume line or confirmed fact; distinguish keyword mention, directly supported experience and missing evidence. Do not infer years, qualifications, employment, work authorization, eligibility or certification from a keyword.
- Display explanation and source beside each match. The user may correct requirements or facts; drafts do not change the resume or confirmed facts.
- Test false positives, negations, alias matching, no resume text, missing requirements and private-file access.

### D07 — Billing and entitlements

- Confirm product packaging, free beta, personal pricing, organization pricing and commercial release criteria before charging.
- Use sandbox billing integration only after provider approval; role restrictions, signed webhook validation, idempotency, subscription/entitlement mapping, cancellation and reconciliation.
- An unconfirmed payment, failed webhook or failed subscription change must not silently grant or revoke access. Existing free data remains protected and exportable.
- Keep payment credentials out of model context. No AI can change payments, rates, invoices, commissions, expenses, hours, taxes, payouts or subscriptions.

### D08 — Organization and staffing workspace pilot

- Keep COSIT_COMPANIES off until role and workspace separation is tested with multiple organizations and five roles.
- Shared CRM: company/contact import, duplicate resolution, ownership, task and history.
- Recruiting: candidate consent, documented checks and human approval before submissions; signed RTR, agreed rate and eligibility evidence; independent vendor submissions, interviews, offers and placements.
- Finance: authorized human operations only; exact database-calculated rates, hours, invoices, credits/refunds, payments, commissions and splits. Approved/posted records remain locked or reverse through the sanctioned workflow.
- Pilot in an isolated test organization with fake data, then a small approved real pilot. No AI financial writes, direct or indirect.

### D09 — Integrations and automation

- Gmail read-only sync and suggestion review; display provenance and consent, revoke tokens on disconnect, manage quota and retries without duplicates. Do not send raw Gmail content to external AI providers under the current privacy promise.
- Calendar: explicit scope, event draft/review and clear synchronization errors. Avoid automatic sending or rescheduling without owner-approved rules.
- Job source capture: supported public sources, permitted APIs, pasted text or user-provided data. No bypass of platform restrictions.
- Outlook, browser extension, autofill and WhatsApp Business are separate consented modules, not prerequisites for the core release. Never auto-submit to recruiters or send unsolicited messages.
- Preserve manual alternatives and make external failures recoverable; add monitoring, idempotency, access tests and a disconnect path for each integration.

### D10 — AI engineering foundation

Use [AI architecture](../architecture/ai-architecture.md) and the enterprise AI engineering standard; reconcile differences with the approved PRD before coding.

- **Provider and model registry:** explicit owner-selected provider, model/version, allowed use, budgets and kill switch. Separate development/test/production settings. No paid AI or external data transfer before approval.
- **Policy boundary:** AI has no database credentials, direct execution, shell, browser or unrestricted tools. Server controls scope and authorizes every request. Fetch only authorized records with named fields; model cannot supply its own tenant or identity. The application validates output.
- **RAG:** retrieval on approved, tenant-scoped, access-controlled source data; document/source ID, version and evidence; redact sensitive fields. Delete or revoke derived indexes with the source. Use fixed deterministic retrieval first; add embeddings only when evaluated and necessary.
- **Data governance:** no credentials, tokens, protected candidate checks, raw Gmail, hidden instructions or unapproved private files in prompts, indexes, logs or training. AI data consent is separate from login and Gmail consent.
- **Fine-tuning:** optional, never the first solution. Try rules, prompts and RAG first. If accuracy still needs improvement, get explicit dataset and spend approval; use consented, anonymized or synthetic samples, holdout data, versioned evaluation, rollback and privacy review. Never train on private mailbox data.
- **Validation:** schema-constrained output, evidence citation/ID allowlist, missing-data abstention, injection resistance, tenant isolation, no fabricated qualifications, rate limits and cost accounting. Refuse unsupported actions. Maintain versioned tests for every release.
- **Financial scope:** financial AI is strictly read-only, only for explicitly authorized aggregate explanations. No model action or suggested automation may create, alter, approve, post, reverse, pay, refund, or delete financial records or change billing/permissions. A human must use normal application workflows independently. A confirmation step does not permit an AI financial write.
- **Approval gate:** security reviewer and test evidence before provider activation; user approves provider, privacy, costs and rollout separately.

### D11 — AI-assisted productivity

Implement from smallest to most complex. Each feature has its own tool allowlist and tested evidence model:

1. Read-only natural-language search with verified filters and source records.
2. Job and submission summaries with original references, dates and explicit missing fields.
3. Resume comparison and evidence-backed suggestions, never fabricate or automatically modify qualifications.
4. Recruiter follow-up draft that can be edited or discarded; never send automatically.
5. Vendor analytics explanation based on deterministic app calculations.
6. Optional bounded agents after approval: planner generates structured proposal, deterministic verifier checks rules/permissions, human approves nonfinancial writes through existing app actions. No arbitrary execution. No financial write or external submission at any level.

For each release test malicious record text, conflicting sources, hallucinated IDs, tenant mixing, missing permission, limit exceeded, model timeout, failure to validate, repeated requests and audit/rollback. Supply an AI-off manual path.

### D12 — Commercial launch and operations

- PRD AC-01–28 traced to tests, proof and responsible reviewer. Mark each as passed, failed, not tested, or explicitly deferred/off with owner approval. A deferred feature is not a pass; do not waive a mandatory commercial-release criterion. No critical or high issue open; verify remaining medium/low risks with owner.
- Establish support, runbook, privacy/data deletion, incident response, error reporting, backup/restore, dependency updates, usage/cost controls, feature flags and rollback.
- Separate personal production launch from workspace and AI feature enablement. Expand only after the corresponding gate.
- Measure task completion, time to record first submission, duplicate warnings, successful save/scan, search and follow-up completion, usability feedback and reliability without logging email/resume contents.
- Maintain backlog. Repeat review/acceptance/release cycle; never call an unverified feature complete.

## 5. Engineering team and collaboration

Follow [CLAUDE.md](../../CLAUDE.md), the project skills and ASD-STE100 principles for clear English, one term per concept and short instructions. Use the existing toolchain; do not install external skills or plugins without the owner's yes.

| Role | Responsibility | Handoff/evidence |
| --- | --- | --- |
| Owner/product manager | Scope, priorities, decisions and acceptance | Approved requirement and acceptance criteria |
| Solution architect | Data, dependencies, boundaries, interfaces | Small technical design and migration/rollback if needed |
| UX designer | Critical flows, desktop/mobile states and accessibility | Reviewed flow and interaction acceptance checklist |
| Frontend, backend, integration and AI engineers | One approved task each, isolated branches | Focused diff and tests; preserve existing behavior |
| Security engineer | Authorization, data, integration, AI and financial boundaries | Threat review and negative tests |
| QA engineer | Independent acceptance, regression, concurrency and browser checks | Commands, results, failures and evidence |
| Code reviewer | Independent review; not the author | Verdict and resolved findings |
| DevOps/release engineer | CI, recovery, preview and production gates | Migration rehearsal, readiness and rollback |
| Technical writer | Update affected docs, task status, changelog | Current record of implementation and limitations |

**Collaboration pattern:** sequential for discovery → design → build → verification → release; parallel worker branches for truly independent tasks; generator/verifier for code and AI outputs; shared backlog/decision record for team coordination. Use no group discussion without a design question. Never have two agents edit the same files concurrently.

**Task template:** objective, PRD section/AC, dependencies, affected files, access/data effects, acceptance cases, owner, branch, status, test results, reviewer, rollback and docs. Use the existing Trello card if accessible; use linked GitHub issues and PRs as evidence. If Trello is unavailable, say so. Do not claim status updates that did not occur.

## 6. Definition of done and release gates

1. **Requirement gate:** product behavior and exception cases approved. New schema, new dependency, multi-area design, data deletion or paid integration needs explicit design approval.
2. **Build gate:** targeted changes only, validated inputs, correct source-of-truth and tenant permissions, no hidden errors, updated docs/changelog. 
3. **Test gate:** npm run lint; npm run typecheck; npm test; npm run build; npm run test:db when relevant; npm run build:test and npm run test:e2e on the throwaway environment. CI must pass on the exact head and again on combined code. Confirm browser and database job status, not only app job. Test phone and desktop, accessibility and actual meaningful user journeys.
4. **Independent review gate:** another reviewer checks the full diff. Security review for access, data, integration, package or AI changes. No unresolved critical/high defects.
5. **Release candidate gate:** dev → test via PR, approved sandbox or preview, migrations trial, test data and feature flags; backup and restored copy verified. A failed read shows a clear error, not a misleading empty list.
6. **Production gate:** separate owner approval for database migrations and releases. test → main via merge commit; never push main/test directly. Verify compatibility and rollback. Enable feature flags separately with owner approval.
7. **Completion gate:** smoke test production via authorized account; update roadmap/project status and backlog. Record actual evidence, not only an intention.

**Status words:** Planned, Ready, In Progress, In Review, QA, Blocked, Draft (code exists but not merged), Off (code exists but feature disabled), Live (deployed), Verified (evidence recorded). No test not run may be marked passed. Never report all development complete merely because a prototype or PR exists.

## 7. Owner decisions before dependent work

| Decision | Recommended default | Required before |
| --- | --- | --- |
| Approve data integrity and core behavior | Existing ROADMAP decisions 2–5, 9–13; retain duplicate warning, fixed stages during first release, permitted public capture, audited history | Merge/release #60–#61 and enabling job search |
| Release of #62–#64 | Integrate only after review and latest CI; keep production unchanged until release approval | Merge and deployment |
| Beta vs commercial | Invite limited beta after privacy, support and email gates; charge only when approved commercial criteria are met | Inviting/external launch and billing |
| Account deletion/retention | Reviewed, complete export/deletion design with retention and audit/legal obligations assessed | Destructive implementation |
| In-app vs external reminders | In-app first; add email/calendar only with consent and approved service | D05/D09 |
| Pricing and provider | Keep free beta, confirm subscriptions and organization packaging; approve vendor before code | D07 |
| Workspaces/finance | Pilot separate tenant with authorized roles; financial logic deterministic, human-only writes | D08 feature flag |
| AI provider/data/budget | No paid AI before selection; RAG before fine-tuning; no raw Gmail transfer; financial read-only boundary | D10/D11 |
| Full release | Confirm PRD AC-01–28 and scope of enabled modules, then explicit production approval | D12 |

## 8. Acceptance traceability

Use [ROADMAP.md](ROADMAP.md) as the source for the detailed AC matrix. Update its status only when evidence exists. The key assignments are:

- AC-01–07, AC-10, AC-25–26: D01; retain regression tests in every later milestone.
- AC-08–09, AC-11–13, AC-19: D02; D03 includes usability of the same flows.
- AC-14–18: D03.
- AC-20–22: D05.
- AC-23: D06.
- AC-24: D06 (confirmed facts), D10–D11 (model proof).
- AC-27–28: each milestone, final verification D12.

Account deletion, retention, full export, notification choices, billing, accessible UI and integration permission policies also have gates even where the consolidated AC table omits an individual number.

**Next engineering work:** resolve the remaining #63 browser failure and confirm #64's latest passing checks; review and integrate #60–#64 in dependency order. Complete review-before-save for the job description and account privacy gaps. Then trial the release and proceed to tracking, analytics and resume evidence. No production changes or automatic merges are part of approving this plan.
