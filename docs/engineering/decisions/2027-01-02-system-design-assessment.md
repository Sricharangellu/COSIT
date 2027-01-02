# The system design document compared with COSIT, Jan 2, 2027

The owner sent a system design document on Jan 2, 2027: a multi-tenant CRM, built as a modular monolith, that can grow to 1 million registered users. This page compares
it with the code on `dev` at `2f2abdc`. It is a snapshot and decides nothing. The PRD, [DECISIONS.md](../../decisions/DECISIONS.md) and the order of work in
[record 0002](0002-order-of-work.md) stay as they are until the owner changes them.

## In short

- **The architecture already matches.** COSIT is one app on one PostgreSQL database, divided by tenant, with the access rules in the database. Nothing has to be rebuilt.
- **The gaps are in operations:** regular backups, locked branches, measured speed, alerts, and work in the background. Most are already in record 0002.
- **Two parts contradict earlier decisions** and need the owner: the general sales CRM, and Clerk. See [Decisions for the owner](#decisions-for-the-owner).
- **The document's own definition of done is not met:** of its ten points, none is fully met, seven are partly met and three are missing.

**Met** = in the code and tested in CI. **Partly** = something is missing, or it is built but not released. **Missing** = not there.
Live settings of Supabase, Vercel and Google were not checked.

## Section by section

| Section | State | Evidence | Gap |
| --- | --- | --- | --- |
| 1 Overview | Partly | Tenants are *workspaces*. Companies, contacts, a submission pipeline, activities and client invoicing exist | Sales leads, deals and subscriptions. The PRD describes another product: decision 1 |
| 2 Principles | Partly | Stateless app, rules in the database, simple stack. Module boundaries are checked in CI by #81, still open | Central metrics and traces, proof under load |
| 3 Architecture | Partly | Vercel in front, app, sign-in, domain rules in PostgreSQL. Pages read with the person's own rights ([EDD.md](../../architecture/EDD.md#architecture)) | Queue and workers. A cache, which nothing needs yet |
| 4 Technology | Partly | Next.js, TypeScript, PostgreSQL and Vercel are the same | Clerk, an ORM, Redis, BullMQ, R2, Stripe and Sentry are not used: [below](#technology) |
| 5 Database | Partly | 46 tables. UUIDs, composite foreign keys that cannot cross a workspace, about 80 indexes, and a test that fails if any table lacks row-level security ([rls_test.sql](../../../supabase/tests/rls_test.sql)) | Regular backups (#78, open), point-in-time recovery, some indexes (card 31) |
| 6 Scalability | Partly | No state on the server, lists are paged and filtered in the database | No load test. No definition of active users, requests a second or concurrent users |
| 7 Security | Partly | Five roles, access check in every page and action, Zod, strict script policy, encrypted Gmail tokens, audit log, resume files checked by content, `npm audit` in CI | Two-step sign-in for users. Sign-in limits are built, not released. Access tests for every table (0002, step 2) |
| 8 Reliability | Partly | Time limits on calls to other services, health check, payments and expenses carry a key, so that sending twice saves once, database changes in two steps, a way back in the [runbook](../RUNBOOK.md#go-back-a-version) | Retry with growing waits, circuit breakers, a queue with dead letters. A rehearsed way back |
| 9 Performance | Partly | One local measurement: 7 ms for a query at 46,000 submissions ([assessment](0002-assessment.md)). Server errors are recorded | No targets were agreed or measured. No browser errors, response times or use per tenant |
| 10 Deployment, testing | Partly | `dev` → `test` → `main`, a separate test database. CI runs lint, types, unit, database, migration, browser and build checks | Branch locks, a scan of our own code for weaknesses, load, stress and recovery tests |
| 11 Growth | Partly | COSIT is in the document's phase 1, "secure foundation" (1 to 1,000 users), with three accounts at the last count | Measured triggers for the later phases: [below](#when-to-add-more) |
| 12 Rules | Partly | No early complexity or microservices, decisions are recorded, migrations are tested | Merging without green checks is still possible until `main` and `test` are locked |

### Core entities (section 5)

| In the document | In COSIT |
| --- | --- |
| Tenants, users, roles, permissions, audit logs | `workspaces`, `workspace_members`, `roles`, `permissions`, `role_permissions`, `audit_logs` |
| Customers, contacts, activities | `companies`, `contacts`, `tasks`, `activities` |
| Communications | Entries by hand and Gmail headers in `activities`. Nothing is sent from COSIT |
| Deals, pipelines | `jobs` and `submissions` with ten fixed stages. No sales deals |
| Leads | None. The PRD does not ask for them |
| Subscriptions | Only a plan name in `profiles`. No payment |

### Definition of done (section 13)

| Point | State | What is missing |
| --- | --- | --- |
| Tenant isolation verified | Partly | Tests for every table, and an outside security test |
| Sign-in and permissions tested | Partly | The same, and unit tests for the errors of sign-up |
| Database benchmarked | Missing | |
| Load and stress tests pass | Missing | Targets first |
| Monitoring and alerts work | Partly | The hourly check ran every four to nine hours in its last 15 runs. Browser errors, a second person on the alerts |
| Backups and restore verified | Partly | Two backups by hand, one restored. #78 makes them daily |
| Deployment and rollback tested | Partly | A rehearsal of going back a version |
| Critical weaknesses resolved | Partly | None is known. Nobody outside has looked |
| API and database documented | Partly | Both are documented. What is live and what is not needs correcting |
| Costs and capacity understood | Missing | |

## Technology

The document says that choices must be checked against workload, complexity and price. Prices were read on Jan 2, 2027.

| Recommended | Today | Recommendation | Change when |
| --- | --- | --- | --- |
| **Clerk** | Supabase Auth | **Keep Supabase Auth.** Clerk was rejected on Dec 23, 2026. Every access rule uses Supabase's user id, so changing means rewriting the rules and moving the accounts. [Clerk](https://clerk.com/pricing.md) would cost about $17,200 a month at 1 million monthly retained users, by its list price. Supabase [has two-step sign-in too](https://supabase.com/docs/guides/auth/auth-mfa) | A customer needs something in sign-in that Supabase lacks |
| **Prisma or Drizzle** | Supabase client and SQL migrations | **Add none.** The client sends each query with the person's own rights. An ORM connects to the database directly, and would need that protection built again | Queries become too complex for the client and database functions |
| **Redis** | None | **Wait.** Pages are personal, so little can be shared between people. Limits are counted in PostgreSQL | A measured, repeated read misses its target after its indexes are right |
| **BullMQ or a managed queue** | None | **The managed option.** Start with [Supabase Cron](https://supabase.com/docs/guides/cron) for reminders, then [Supabase Queues](https://supabase.com/docs/guides/queues), inside the same database. BullMQ also needs Redis and a worker that always runs. [Vercel offers such workers](https://vercel.com/docs/background-workers) only as a beta | Jobs slow the database down |
| **Cloudflare R2** | Resume files in PostgreSQL, 1 MB each | **Wait,** as decided on Dec 28, 2026 | Files are more than half of the database |
| **Stripe** | None | **Yes, when charging starts.** Already planned | |
| **Sentry** | Our own error list, without personal data | **Decide before the first invitations.** Our list has no browser errors. [Sentry](https://sentry.io/pricing.md) is free for one user and 5,000 errors. It would be a new supplier that receives data, so it has to be set to send no personal data, and named on the privacy page | |
| **Vercel** | The same | Keep | |

## Decisions for the owner

1. **Which product is this?** The document describes a general CRM with leads, deals and sales pipelines for many kinds of business. PRD 1.1 describes one job through several vendors, for IT
   consultants first. *Recommended: keep the PRD, and use the document as the technical standard.* A general CRM would compete with many products, and would delay the
   first invitations. If the owner wants it, the PRD changes first.
2. **Keep today's technology,** and add a tool only when its reason in the table above comes true? *Recommended: yes.*

If either answer differs from the recommendation, the change goes through [`/decide`](../DECISION_ENGINE.md) in Critical mode before any code.

## Gaps by value and risk

| | Gap | Why here | Where it is planned |
| --- | --- | --- | --- |
| 1 | Regular backups and a restore test | Lost data cannot be repaired | 0002 step 1, #78 |
| 2 | Lock `main` and `test` | Free, and makes every other check count | 0002 step 1 |
| 3 | Access tests for every table, sign-in limits released | Rule 3 of the document: no access across tenants | 0002 step 2 |
| 4 | A check from outside that really runs often, and browser errors | 99.9 % allows about 43 minutes of trouble a month, and today's check can miss hours | Step 2 covers the check. **Browser errors are planned only after the invitations: move them forward** |
| 5 | Rehearse going back a version | Takes little time, on the test version | **New: add to step 1** |
| 6 | Scan our own code in CI | `npm audit` sees only packages. GitHub's scan is free for public repositories | **New: add to step 2** |
| 7 | Work in the background | Reminders, warning emails and the 18-month deletion need it | Step 7. Choose the queue at its start |
| 8 | Targets, load test, indexes | Nothing may be called scalable before | After the invitations. **New: agree on the targets earlier** |
| 9 | Two-step sign-in for users, an outside security test | Needed before companies trust COSIT with their data | After the invitations, [hosting plan](https://github.com/Sricharangellu/COSIT/pull/82) |
| 10 | Point-in-time recovery | Loses minutes instead of a day, for [about $100 a month](https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery) on top of the paid plan | **New: decide before charging money** |
| 11 | Stripe and plans | Nobody is charged yet | After consultants use COSIT every week |

## Proposed phases

The order of record 0002 does not change. Only the points marked "new" or "move" above are added.

| Phase | Work | Ends when |
| --- | --- | --- |
| **A. Safe foundation,** before the first invitations | Record 0002, with gaps 1 to 7 | Its gates hold, going back was rehearsed, and a browser error reaches the owner |
| **B. Measured,** after the invitations | Load and stress tests on the test version, with invented data, against the targets. Missing indexes. Costs per 1,000 active users | The targets are met, or the limit is known and written down |
| **C. Ready to charge,** before money or the first company | Gaps 9 to 11, retries and repeated messages handled for payments, use per tenant | An outside test leaves nothing serious open |
| **D. Growth** | Only what the triggers below ask for | |

**Proposed targets,** to confirm in phase A: those of the document (95 % of requests under 300 ms, 95 % of database queries under 100 ms, errors under 0.1 %, 99.9 % available).
Measure pages and saves, because COSIT has no public API. Reading a job link and checking Gmail wait for other sites and are counted apart.

### When to add more

| Measured | Then |
| --- | --- |
| A query misses 100 ms | Look at the query and its index. Then a larger database. Then a read replica |
| One table is so large that its upkeep or indexes miss the targets | Partition it. `job_events`, `activities` and `audit_logs` grow fastest |
| Jobs wait longer than agreed, or slow down the app | Workers of their own |
| One workspace slows down others and indexes do not help | A database of its own, as decided on Dec 28, 2026 |
| One module needs its own scaling, isolation or releases | Only then a service of its own |

One million registered people are not one million at once. Each test therefore names four numbers: registered, active in a month, requests a second, and people at the same moment.

## How this was checked

By one agent, by reading the code, the documents and the open pull requests, on Jan 2, 2027. CI was green on `2f2abdc`. No test was run again and no second agent reviewed it.
Supabase, Clerk, Sentry and Vercel prices and features come from their own pages.
