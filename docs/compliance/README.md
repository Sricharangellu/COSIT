# Compliance record

What protects the data in COSIT, what does not yet, and how we know. As of Dec 30, 2026.

**COSIT is not certified and does not claim to comply with any standard.** This is a self-check by the project, not an audit and not legal
advice. A lawyer should review the [privacy page](../../src/app/privacy/page.tsx). HIPAA is out of scope: COSIT is not made for health data.

| File | Holds |
| --- | --- |
| [DATA.md](DATA.md) | Data held, how long, who has access, suppliers |
| [RISKS.md](RISKS.md) | Risks, and what to do in an incident |

Used in all three files:

- **Live:** on the live site today, or in its database. That is `main` at `1dfdf63`, released on
  [Dec 29, 2026](../releases/2026-12-29-monitoring-gmail.md).
- **Draft:** built and merged into `dev`, not live: the submissions table, vendors, search, saved views and the link reader, with their database changes.
- **Switched off:** built, but hidden by a setting: the job search (`COSIT_JOB_SEARCH`) and the company side (`COSIT_COMPANIES`).
  For the company side this hides only the pages: see [DATA.md](DATA.md#company-features).
- **Planned:** not built.
- **Owner must confirm:** the repository cannot prove it.

The live database has the versions `20261221000000` to `20261226400000` ([PROJECT_STATUS.md](../product/PROJECT_STATUS.md#live-database)).

Links open the files of the branch you are reading. A file can be newer than what is live.

## SOC 2 Security, point by point

SOC 2 has nine groups of security criteria, CC1 to CC9. The points below describe them in our own words and are not the full standard.
"In place" means that the repository proves it. An auditor would also ask for evidence over several months, which does not exist yet.

| Group | Point | Status | Proof, and what is missing |
| --- | --- | --- | --- |
| CC1 Responsibility | Written rules for how work is done | In place | Live: [CLAUDE.md](../../CLAUDE.md) and [.claude/rules](../../.claude/rules/security.md) |
| | Someone independent watches over the owner | Missing | One person runs COSIT. AI reviewers are not independent oversight |
| | Clear responsibilities | Partly | Live: agent roles in [.claude/agents](../../.claude/agents/security-engineer.md). The owner holds every human role, with no deputy |
| CC2 Information | Up-to-date internal documents | Partly | Live: [EDD.md](../architecture/EDD.md), [PROJECT_STATUS.md](../product/PROJECT_STATUS.md) and the [list of documents](../../.claude/rules/documentation.md). Nobody checks them on a schedule |
| | People are told what happens to their data | Partly | The [privacy page](../../src/app/privacy/page.tsx) is live and matches the live code as far as we know. [The draft brings its own additions](DATA.md#the-privacy-page). Owner must confirm whether a lawyer has reviewed it |
| | People can report a problem | Partly | Live: [support link](../../src/components/support-link.tsx). It shows no address if `NEXT_PUBLIC_SUPPORT_EMAIL` is empty, and the build does not check that. A support address is still on the [list of next steps](../product/PROJECT_STATUS.md#next) |
| CC3 Risks | Risks are written down and reviewed | Partly | [RISKS.md](RISKS.md) is a first version. No review date is set |
| CC4 Checking | Protections are tested regularly | Partly | Live: [CI](../../.github/workflows/ci.yml) runs access and browser tests on pull requests. Nobody reviews the other protections on a schedule |
| | Problems are recorded and followed up | Partly | Live: [issue form](../../.github/ISSUE_TEMPLATE/bug.yml), and Trello by [CLAUDE.md](../../CLAUDE.md). Owner must confirm that findings are closed |
| CC5 Controls | Protections are chosen to fit the risks | Partly | [RISKS.md](RISKS.md) links the two for the first time. Several risks have no protection yet |
| | Rules are enforced by tools | Partly | Live: [hooks](../../.claude/hooks/guard-files.mjs) and [branch check](../../.github/workflows/branch-flow.yml). GitHub does not block a merge yet: [BRANCHING.md](../BRANCHING.md#what-is-enforced) |
| CC6 Access | One person cannot reach another's records | In place | Live: row-level security since [init.sql](../../supabase/migrations/20261221000000_init.sql), tested in [rls_test.sql](../../supabase/tests/rls_test.sql), [workspaces_test.sql](../../supabase/tests/workspaces_test.sql) and [crm_test.sql](../../supabase/tests/crm_test.sql). A test checks that every table has it, also tables added later |
| | Safe sign-in for users | Partly | Supabase Auth. The [app](../../src/lib/validation.ts) asks for 8 characters, lets people change their password with the current one, and signs out other devices. No two-step sign-in. Confirming the email worked on live. Owner must confirm that live requires it, and the password length set there |
| | Safe sign-in for the owner | Partly | Few people have access: [DATA.md](DATA.md#who-has-access). Owner must confirm two-step sign-in on every account |
| | Access is reviewed and removed on time | Missing | No review is recorded and none is planned |
| | Keys are protected | Partly | No service-role key in the app. Live: [settings.ts](../../src/lib/settings.ts) stops a build with a secret key in the public setting. No schedule for replacing keys |
| | Data is encrypted | Partly | Live: Gmail tokens, by [gmail.ts](../../src/lib/gmail.ts). Owner must confirm encryption of the database and connections with the suppliers |
| | Data is deleted when no longer needed | Partly | Deleting works, see [DATA.md](DATA.md#how-long-and-how-it-is-deleted). No limit for unused accounts, no written steps for deleting an account |
| | Protection against attacks from outside | Partly | Live: [security headers](../../next.config.ts) and [script policy](../../src/lib/content-security.ts). No request limits of our own, except for reported errors. Draft: the [link reader](../architecture/EDD.md#reading-a-job-link) opens outside pages from COSIT's server, with checks against reaching inside networks and a limit for each person |
| | Only checked code gets in | Partly | Live: lock file, `npm audit` and pinned actions in [CI](../../.github/workflows/ci.yml) |
| | Buildings and machines are protected | Partly | Left to the suppliers. Owner must confirm their reports, and the protection of the owner's own computer |
| CC7 Operation | Weak spots are found | Partly | Live: `npm audit`, [Dependabot](../../.github/dependabot.yml). No outside security test is recorded |
| | Trouble is noticed | Partly | Live: [hourly check](../../.github/workflows/monitor.yml), which emails the owner, and [error list](../../supabase/migrations/20261226100000_monitoring.sql). Neither looks for break-ins |
| | Incidents are handled by a plan | Partly | Live: [/incident-response](../../.claude/skills/incident-response/SKILL.md), [RUNBOOK.md](../engineering/RUNBOOK.md) and [RISKS.md](RISKS.md#incidents). No rehearsal is recorded |
| | Data can be restored | Partly | Two backups were made on Dec 29, 2026, and the first was restored: [RUNBOOK.md](../engineering/RUNBOOK.md#back-up-and-restore). Daily encrypted ones with a restore check are built and not installed. There is no second copy yet |
| CC8 Changes | Changes are tested and approved | Partly | Live: [CI](../../.github/workflows/ci.yml) and [WORKFLOW.md](../engineering/WORKFLOW.md). The owner is the only human approver, and the steps can be bypassed |
| | Database changes are controlled | Partly | Live: migrations, access tests, and a trial run in [supabase/release](../../supabase/release/trial.sql). CI compares the release scripts with the migrations. The launch went out [without a backup](../releases/2026-12-29-launch.md) |
| | Testing is apart from live | Partly | There are two Supabase projects, as [BRANCHING.md](../BRANCHING.md#databases) asks. Checked by the project lead on Dec 28, 2026: a sign-up on the preview of `test` arrived in the test project, and the number of accounts in live did not change. Previews of other branches share that setting but were not checked |
| CC9 Disruption | COSIT can continue after a serious disruption | Missing | No plan for the loss of a supplier, an account or the owner |
| | Suppliers are checked | Partly | Listed in [DATA.md](DATA.md#suppliers). Owner must confirm contracts and security reports |

## Keep it true

Update these files when a table, supplier or protection changes, and with every release: what went out changes from "Draft" to "Live".
Change the commit and the database versions above as well.
