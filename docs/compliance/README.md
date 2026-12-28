# Compliance record

What protects the data in COSIT, what does not yet, and how we know. Written Dec 28, 2026.

**COSIT is not certified and does not claim to comply with any standard.** This is a self-check by the project, not an audit and not legal
advice. A lawyer should review the [privacy page](../../src/app/privacy/page.tsx). HIPAA is out of scope: COSIT is not made for health data.

| File | Holds |
| --- | --- |
| [DATA.md](DATA.md) | Data held, how long, who has access, suppliers |
| [RISKS.md](RISKS.md) | Risks, and what to do in an incident |

Used in all three files:

- **Live:** on `main` today. **Launch:** in the launch version, not live yet. **After launch:** the monitoring change (#38),
  finished but merged only after the launch. **Later:** in the launch version, but
  its pages are switched off. For company features that only hides them: see [DATA.md](DATA.md#company-features).
- Files for working on COSIT, such as rules, hooks and checks, are used on `dev` already. "Launch" says that they are not on `main` yet.
- **Owner must confirm:** the repository cannot prove it.

## SOC 2 Security, point by point

SOC 2 has nine groups of security criteria, CC1 to CC9. The points below describe them in our own words and are not the full standard.
"In place" means that the repository proves it. An auditor would also ask for evidence over several months, which does not exist yet.

| Group | Point | Status | Proof, and what is missing |
| --- | --- | --- | --- |
| CC1 Responsibility | Written rules for how work is done | In place | Live: an older, shorter [CLAUDE.md](../../CLAUDE.md). Launch: its current version and [.claude/rules](../../.claude/rules/security.md) |
| | Someone independent watches over the owner | Missing | One person runs COSIT. AI reviewers are not independent oversight |
| | Clear responsibilities | Partly | Launch: agent roles in [.claude/agents](../../.claude/agents/security-engineer.md). The owner holds every human role, with no deputy |
| CC2 Information | Up-to-date internal documents | Partly | Launch: [EDD.md](../architecture/EDD.md) and the [list of documents](../../.claude/rules/documentation.md). Not all are current: EDD.md says no staging database is documented and asks for a backup before a release, and [PROJECT_STATUS.md](../product/PROJECT_STATUS.md) is from Dec 23, 2026 |
| | People are told what happens to their data | Partly | The [privacy page](../../src/app/privacy/page.tsx) is live, but differs from the code in places and no lawyer has reviewed it (owner must confirm) |
| | People can report a problem | Partly | Launch: [support link](../../src/components/support-link.tsx). It shows no address if `NEXT_PUBLIC_SUPPORT_EMAIL` is empty, and the build does not check that |
| CC3 Risks | Risks are written down and reviewed | Partly | [RISKS.md](RISKS.md) is a first version. No review date is set |
| CC4 Checking | Protections are tested regularly | Partly | Live: [CI](../../.github/workflows/ci.yml) runs the access tests on pull requests. Launch: more of them, and browser tests. Nobody reviews the other protections on a schedule |
| | Problems are recorded and followed up | Partly | Launch: [issue form](../../.github/ISSUE_TEMPLATE/bug.yml), and Trello by [CLAUDE.md](../../CLAUDE.md). Owner must confirm that findings are closed |
| CC5 Controls | Protections are chosen to fit the risks | Partly | [RISKS.md](RISKS.md) links the two for the first time. Several risks have no protection yet |
| | Rules are enforced by tools | Partly | Launch: [hooks](../../.claude/hooks/guard-files.mjs) and [branch check](../../.github/workflows/branch-flow.yml). GitHub's free plan cannot block a merge: [BRANCHING.md](../BRANCHING.md#what-is-enforced) |
| CC6 Access | One person cannot reach another's records | In place | Live: row-level security in [init.sql](../../supabase/migrations/20261221000000_init.sql), tested in [rls_test.sql](../../supabase/tests/rls_test.sql). Launch: also [workspaces_test.sql](../../supabase/tests/workspaces_test.sql) and [crm_test.sql](../../supabase/tests/crm_test.sql) |
| | Safe sign-in for users | Partly | Supabase Auth. The [app](../../src/lib/validation.ts) asks for 8 characters. No two-step sign-in. Owner must confirm the live settings for email confirmation and password length |
| | Safe sign-in for the owner | Partly | Few people have access: [DATA.md](DATA.md#who-has-access). Owner must confirm two-step sign-in on every account |
| | Access is reviewed and removed on time | Missing | No review is recorded and none is planned |
| | Keys are protected | Partly | No service-role key in the app. Launch: [settings.ts](../../src/lib/settings.ts) stops a build with a secret key in the public setting. No schedule for replacing keys |
| | Data is encrypted | Partly | Gmail tokens: [gmail.ts](../../src/lib/gmail.ts). Owner must confirm encryption of the database and connections with the suppliers |
| | Data is deleted when no longer needed | Partly | Deleting works, see [DATA.md](DATA.md#how-long-and-how-it-is-deleted). No limit for unused accounts, no written steps for deleting an account |
| | Protection against attacks from outside | Partly | Live: [security headers](../../next.config.ts). Launch: [script policy](../../src/lib/content-security.ts). No request limits of our own |
| | Only checked code gets in | Partly | Lock file. Launch: `npm audit` and pinned actions in [CI](../../.github/workflows/ci.yml) |
| | Buildings and machines are protected | Partly | Left to the suppliers. Owner must confirm their reports, and the protection of the owner's own computer |
| CC7 Operation | Weak spots are found | Partly | Launch: `npm audit`, [Dependabot](../../.github/dependabot.yml). No outside security test is recorded |
| | Trouble is noticed | Partly | After launch: [hourly check](../../.github/workflows/monitor.yml) and [error list](../../supabase/migrations/20261226100000_monitoring.sql). Neither looks for break-ins. Until then nothing gives an alarm |
| | Incidents are handled by a plan | Partly | Launch: [/incident-response](../../.claude/skills/incident-response/SKILL.md), [RISKS.md](RISKS.md#incidents). After launch: [RUNBOOK.md](../engineering/RUNBOOK.md). No rehearsal is recorded |
| | Data can be restored | Missing | No backup is planned for the launch, and [EDD.md](../architecture/EDD.md#known-gaps) says restoring was never rehearsed |
| CC8 Changes | Changes are tested and approved | Partly | Live: a simpler [CI](../../.github/workflows/ci.yml). Launch: its current version and [WORKFLOW.md](../engineering/WORKFLOW.md). The owner is the only human approver, and the steps can be bypassed |
| | Database changes are controlled | Partly | Live: migrations and access tests. Launch: more tests, and a trial run in [supabase/release](../../supabase/release/trial.sql). The launch goes out without a backup |
| | Testing is apart from live | Partly | There are two Supabase projects. Launch: [BRANCHING.md](../BRANCHING.md#databases) asks for this. Checked by the project lead on Dec 28, 2026: a sign-up on the preview of `test` arrived in the test project, and the number of accounts in live did not change. Previews of other branches share that setting but were not checked |
| CC9 Disruption | COSIT can continue after a serious disruption | Missing | No plan for the loss of a supplier, an account or the owner |
| | Suppliers are checked | Partly | Listed in [DATA.md](DATA.md#suppliers). Owner must confirm contracts and security reports |

## Keep it true

Update these files when a table, supplier or protection changes, and when the launch version or the monitoring change goes live: its label then becomes "Live".
