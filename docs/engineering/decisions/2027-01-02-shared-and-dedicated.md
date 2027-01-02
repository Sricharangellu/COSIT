# One codebase, two ways to host: shared by default, dedicated on request

| | |
| --- | --- |
| **Date, commit read** | Jan 2, 2027, `2f2abdc` |
| **Mode** | Critical: it sets the multi-tenant architecture |
| **Decision** | Companies share one COSIT. A company with a signed need gets the same released commit in its own Vercel and Supabase projects. Nothing is built for it before a customer commits |
| **Owner's approval** | **Given, Jan 2, 2027,** on a decision card in the project: this plan, with the check on who may have an organization moved into step 2 of record 0002. Each build, merge, purchase and release still needs its own yes |
| **Status** | Approved, not built. A plan only: no code, purchase or change on live |

## Problem

The owner asked for customer-specific instances, data isolation, role-based access, custom configurations, workflow customization, subscriptions and cloud
hosting, and for both hosting models: shared multi-tenant and dedicated tenant instances. PRD 6.2, 14, 21 and 22.1; AC-25. The entry "One database" in
[DECISIONS.md](../../decisions/DECISIONS.md) (Dec 28, 2026) already allowed separate storage when a contract or a law demands it.

[Record 0002](0002-order-of-work.md) lists the company side, billing and a new hosting setup as "not now". **This record is the direction after that list. It does
not change the list,** except for the one check that the owner added to step 2.

| Asked for | In the code | Missing |
| --- | --- | --- |
| Instances | Database address and key are settings, fixed at build time (`src/lib/env.ts`) | Setup, upgrade and recovery steps, invitation-only sign-up |
| Isolation | `workspace_id`, row-level security, composite keys | Access tests for every table (0002, step 2), export and closing of an organization |
| Roles | Five fixed roles, `audit_logs` | Roles of a company's own. Not planned |
| Configuration | The workspace's name | A settings table |
| Workflow | Fixed statuses; `pipeline_stage` is generated | Everything |
| Subscription | `profiles.plan` for a person, unused permission `billing.manage` | Plan and status per organization, payment |
| Cloud | Vercel, Supabase | Regular backups, domain, email (0002, steps 1 and 8) |

## Options and independent votes

- **A:** shared only.
- **B:** one codebase and release, hosted in two ways.
- **C:** one app that picks a database for each tenant at request time.
- **D:** first a system that sets up customers automatically.

| Agent | Vote | Main reason |
| --- | --- | --- |
| `solution-architect` | B | Needs almost no app code. C needs tenant routing before sign-in |
| `security-engineer` | B | Isolation is sound by design. C adds a boundary where one mistake affects every company |
| `devops-release-engineer` | B | The database address is a build setting. D automates a process nobody has done once |
| `product-manager` | B | A refuses what the owner asked for. C does not give a company its own app |

## Who took part

| Agent run | Role | Date | Commit | Own vote |
| --- | --- | --- | --- | --- |
| `solution-architect` | Voter, one round | 2027-01-02 | `2f2abdc` | B |
| `security-engineer` | Voter, one round | 2027-01-02 | `2f2abdc` | B |
| `devops-release-engineer` | Voter, one round | 2027-01-02 | `2f2abdc` | B |
| `product-manager` | Voter, one round | 2027-01-02 | `2f2abdc` | B |
| `security-engineer`, a separate run | Red team and devil's advocate | 2027-01-02 | `2f2abdc` | B, only with changes |
| `solution-architect`, a separate run | Evaluator | 2027-01-02 | `2f2abdc` | Accept with changes |

The voters read the same file and did not see each other's answers. The lead wrote the question and the combined design. `backend-engineer`, `qa-engineer` and
`ux-designer` did not take part.

## Debate

Skipped: all four chose B, and the limit of six agents was reached with the red team and evaluator. Their differences on details were settled by the lead:
a Supabase organization per dedicated customer (two asked for it, one priced it in the same organization), and deployment without a link to Git.

## Red team

No Critical finding. It judged B acceptable only with these changes, which are in the decision:

| Weakness of the plan | Answer |
| --- | --- |
| A build could point one customer's app at another's database | The deploy script compares project, address, database and commit with a private list, and sets `COSIT_ENV=production` |
| The build guard may skip a deployment made outside Git | Rehearse it. Migrations always work with the previous app |
| A security fix is public while a customer still runs the old version | Security fixes reach every customer the same day. Only features may lag, by one release |
| Invitations need an account, so closing sign-up would lock invited people out | A check for an open invitation in the sign-up service itself |
| Nobody can be invited as the first owner | The operator creates the organization and a one-time owner invitation first |
| A plan check could lock out personal workspaces, which use the same access function | They are exempt, with a test without a plan |
| Not paying could block export and removing a former employee | Read-only, with both still working. Older payment events never replace newer ones |
| Hidden steps hide records, and own names mislead in reports | Hide only empty, optional steps. Exports carry the fixed name too |
| One Google client for several customers | Gmail off on a dedicated setup, unless the customer brings its own |

It named when B is wrong: if a buyer only wants isolated data, sell shared. Before a fourth dedicated customer, automate first.

## Evaluator

**Accept with changes.** Confirmed in the code: the database address fixed at build, `create_workspace` granted to every signed-in person (as
[DATA.md](../../compliance/DATA.md) says), the generated stage, invitations that need a confirmed account, and the access function that personal workspaces share.
Its changes are included: the gate of PRD 22.1, the relation to record 0002, new code for the owner invitation, both access paths
(`workspaces_with()` and `require_permission()`), and a place for the owner's engineering rules. It also pointed out that the order of stages (PRD 6.2) was missing.
Nobody evaluated the text again after these changes.

## Scores

Skipped, one option left.

## Consensus and dissent

Four of four for B. `devops-release-engineer` and the red team doubt that one person can serve many dedicated customers, hence the limit of three.

## Decision and reason

1. **One release, never a branch or SQL for one customer.** Row-level security stays on everywhere.
2. **Dedicated** is for a signed need, at a price that covers hosting and labour, and for at most three customers until their releases are scripted. Each has its own
   Supabase organization, users, keys, domain, backups and health check. Only invited people sign up, and one organization can exist. The list of customers is private.
3. **Order for each dedicated customer:** backup, migrate, check, deploy the released commit, smoke test, record commit and schema version.
4. **Who may have an organization** is decided in the database, not by `COSIT_COMPANIES`. Count existing organizations first, then enforce, then retire the switch.
   Plan and status follow in the same place. Invoices by hand first, Stripe later.
5. **Settings:** one typed row per workspace, changed by a function that writes to the audit log.
6. **Workflow:** own names for stages; then optional steps and required fields; then own stages and their order, each mapped to a fixed stage; automation last.
   Candidate checks, consent, signed RTR, approvals, finance locks and the rule of one active submission can never be switched off.
7. **Order of work:** record 0002 → consultants use COSIT weekly (PRD 22.1) → organizations allowed in the database → export and closing, two-step sign-in, emailed
   invitations → settings and plan → first shared company → required fields and optional steps → dedicated, rehearsed when a customer commits → Stripe → automatic setup.
   The module boundaries have their own work. A job queue comes with the first slow job that needs it.

**Before the first shared company:** the owner opens the company side; tested restore; access tests as another organization, each role and `anon`; an outside security
test; a load test; price, contract and reviewed terms; a written rule for support access. **Before the first dedicated one, also:** a contract, and a rehearsal of
setup, upgrade, going back, restore and removal.

Not promised: SOC 2, single sign-on, hosting in a customer's own cloud account, or a switch from shared to dedicated.

*Change when* several companies ask for dedicated before the first shared one, or a customer needs its own cloud account.

### Put to the owner

All four approved as recommended, Jan 2, 2027.

1. Shared as the default, dedicated only for a signed contract? *Recommended: yes.*
2. At most three dedicated customers until releases are scripted? *Recommended: yes.*
3. A Supabase organization for each, about $25 a month in place of about $10? *Recommended: yes.*
4. Decide in the database who may have an organization already during step 2 of record 0002? *Recommended: yes. It is small, but adds to that list.*

## Evidence

- `npm run test:db` on `2f2abdc`, local Postgres 16: passed. No other test was run, because no code changed.
- Prices read on Jan 2, 2027: [Supabase](https://supabase.com/pricing.md), [Supabase compute](https://supabase.com/docs/guides/platform/manage-your-usage/compute),
  [Vercel Pro](https://vercel.com/docs/plans/pro-plan).
- Not checked: live settings and data, legal requirements, demand, Google's rules for several domains, and how Vercel treats a deployment without Git.
