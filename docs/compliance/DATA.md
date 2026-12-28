# Data, access and suppliers

"Live", "Launch", "After launch" and "Later" are explained in the [README](README.md).

## Data held

Columns are in `supabase/migrations/`; [DATABASE_SCHEMA.md](../architecture/DATABASE_SCHEMA.md) lists all tables.

| Tables | Personal data | About whom | Why | Since |
| --- | --- | --- | --- | --- |
| Supabase Auth | Email, password (kept by Supabase), name given at sign-up | User | Sign-in | Live |
| `profiles` | Name, headline, location, **work authorization**, target rate | User | Own profile | Live |
| `contacts` | Name, title, email, phone, LinkedIn address, notes. Launch adds tags, source and follow-up date | **Other people** | Remember recruiters and hiring managers | Live |
| `companies`, `jobs`, `submissions`, `tasks` | Rates, stages and free text that can name anyone | User and others | Track the job search | Live |
| `activities` | Notes, calls, meetings and synced emails | User and **other people** | History | Live |
| `gmail_connections` | Google address, encrypted token, sync times, last error | User | Gmail, optional | Live |
| Technical data, in no table of ours | Sign-in cookies. A cookie with the user id while connecting Gmail ([start](../../src/app/auth/google/start/route.ts)). IP address, browser and visited addresses, which include **text typed into the contact search**. Launch adds a time zone cookie ([timezone-sync.tsx](../../src/components/timezone-sync.tsx)). Owner must confirm what Supabase and Vercel record | User, and people they search for | Sign-in, running the site | Live |
| `workspaces`, `workspace_members`, `audit_logs` | Who belongs where. The log names deleted and merged contacts | User and **other people** | Separation, history | Launch |
| `app_errors` | None by design: place, code, reference | Nobody | Find errors | After launch |
| `invitations`, recruiting and finance tables | Emails, candidates' work status and checks, pay, invoices | Staff and **candidates** | Staffing companies | Later, but see [below](#company-features) |
| Resumes, facts, preferences, scores, questions, `job_events` | Resume files and text, career, wishes | User, and people they mention | Full job search | Later |

**People who never signed up.** Contacts and candidates are entered by users. COSIT does not tell them, and has no written way to answer
them if they ask what is stored or want it deleted. The [terms](../../src/app/terms/page.tsx) make the user responsible for having the right
to store it. A lawyer should say whether that is enough.

**Sensitive text.** Work authorization can reveal immigration status. Free text can hold anything.

### Company features

`COSIT_COMPANIES` only hides the pages. The tables and functions arrive at launch, and any signed-in user can call them through Supabase's
API, for example `create_workspace` and `invite_member` ([workspaces.sql](../../supabase/migrations/20261223000000_workspaces.sql)). So these
tables can hold data from launch on. Row-level security and the role checks apply all the same.

### Gmail

Only if a user connects it, and only if three settings exist ([gmail.ts](../../src/lib/gmail.ts)). Owner must confirm whether it is on in live.

| | |
| --- | --- |
| Permission | `openid`, `email` and `gmail.readonly`. The last one would allow reading whole emails; the code asks for the "metadata" format |
| Requested for each email | From, To, Cc, Subject, Date, List-Unsubscribe. Google also sends the message and thread number, the time and labels, and **may send a short preview of the text**, because the code does not limit the other fields. Not checked on a real response |
| Which emails | Exchanged with saved contacts, at most 300 per sync. The first sync looks back 90 days, later ones start one day before the last. Saving a suggested person looks back 90 days for that person. For suggestions: up to 200 from the last 90 days, without promotions, social, forums and chats |
| Stored for each email | "Email to" or "Email from" with the saved contact's name, the subject, the time, a link that contains the user's own Google address and the thread number, and the message number ([gmail-parse.ts](../../src/lib/gmail-parse.ts)) |
| Not stored | Email text and any preview of it, attachments, labels, the full list of sender and recipients, suggestions nobody saved |
| Sent to Google | The email addresses of saved contacts, as a search in the user's own mailbox. When connecting: the email the user signs in to COSIT with, as a hint |

The long-lived token is encrypted by the app with AES-256-GCM before it is saved. The key, `GMAIL_TOKEN_KEY`, is in Vercel, not in the
database. The test is [gmail.test.ts](../../src/lib/gmail.test.ts). Short-lived tokens are not stored.

Disconnecting deletes the token and asks Google to end the access. If Google does not confirm, COSIT says so only after launch. **Emails already
logged stay** as activities ([gmail-actions.ts](../../src/app/app/gmail-actions.ts)).

## How long, and how it is deleted

Nothing is deleted because of its age, except the error list (after launch). An unused account stays until someone asks.

| Data | Kept until |
| --- | --- |
| Companies, contacts, jobs, submissions, tasks, activities | The user deletes them ([actions.ts](../../src/app/app/actions.ts)). Launch: **the name of a deleted contact or company stays in `audit_logs`** until the account is deleted ([workspace_crm.sql](../../supabase/migrations/20261224000000_workspace_crm.sql)) |
| Later: sent applications, resumes, versions in use, history, scores | The account is deleted ([job_search.sql](../../supabase/migrations/20261227000000_job_search.sql), [resume_files.sql](../../supabase/migrations/20261229000000_resume_files.sql)) |
| Gmail token | The user disconnects, or the account is deleted |
| `app_errors` (after launch) | 30 days, removed when the next error is stored |
| Vercel's log | About an hour on the free plan, by the [runbook](../engineering/RUNBOOK.md). **Live writes whole database errors there, which can quote what someone typed.** Launch stops this for errors that COSIT handles ([log.ts](../../src/lib/log.ts)). Next.js can still log the message of an unhandled one |
| Gmail sign-in cookie | 10 minutes, or until Google sends the user back |
| Time zone cookie | One year after the last visit, in the browser |
| Sign-in cookies, and technical data at Supabase and Vercel | Owner must confirm |

**Deleting an account.** There is no button. The user writes to support, and the owner deletes the user in Supabase. The database then
removes the personal records. [crm_upgrade_after.sql](../../supabase/tests/crm_upgrade_after.sql) tests this for contacts, submissions and
the workspace (launch). The profile and the Gmail connection go by foreign key ([init.sql](../../supabase/migrations/20261221000000_init.sql),
[gmail.sql](../../supabase/migrations/20261221010000_gmail.sql)), which no test covers. For the later tables, [job_search_test.sql](../../supabase/tests/job_search_test.sql)
and [resume_files_test.sql](../../supabase/tests/resume_files_test.sql) prove it. An organization's records and its log, with email
addresses, stay. Google is not told, so a connected user should disconnect first. The steps are not written down, and nothing tracks the
promised 30 days.

**Taking data along.** Launch: contacts as CSV ([route](../../src/app/app/contacts/export/route.ts)). Later: everything as a ZIP
([route](../../src/app/app/export/route.ts)), without the `audit_logs` entries.

## Who has access

| Who | To what | Limited by |
| --- | --- | --- |
| Visitor | No tables. After launch: may ask whether COSIT works and report an error code | [rls_test.sql](../../supabase/tests/rls_test.sql), [monitoring_test.sql](../../supabase/tests/monitoring_test.sql) |
| User | Own records | Row-level security |
| Member of an organization (pages later, API from launch) | Its records, by role | [workspaces_test.sql](../../supabase/tests/workspaces_test.sql) |
| The app | What the signed-in user may see. It has no service-role key | [server.ts](../../src/lib/supabase/server.ts) |
| **The owner** | **Everything**, through the Supabase dashboard: also notes and, together with the key in Vercel, Gmail tokens | Only by the owner's own conduct |
| AI coding tools | The repository and the live database. Launch: the connection in `.mcp.json` is read-only, which still includes reading records; on `main` it has no such limit. **Commands run with the owner's sign-in can still change the database** | [.mcp.json](../../.mcp.json). [settings.json](../../.claude/settings.json) asks first for the known commands, such as `supabase db push` |
| Suppliers | See below | Their contracts |

Owner must confirm: that nobody else has an account at these suppliers, and two-step sign-in on each of them and on the email account that
can reset them.

## Suppliers

| Supplier | Receives | Known | Owner must confirm |
| --- | --- | --- | --- |
| Supabase | All stored data, sign-in, account emails | Checked by the project lead on Dec 28, 2026: both projects are in us-east-1 | Plan of the live project (believed to be free, without automatic backups), data processing agreement, security report |
| Vercel | All traffic, server logs, settings with keys | Hosts the app | Region, plan terms, data processing agreement |
| GitHub | Code, issues, test runs with invented data | Launch: no customer data belongs there ([rule](../../.claude/rules/security.md)) | That none is there |
| Google | Gmail searches and tokens, for users who connect | Public use of `gmail.readonly` needs Google's review ([README](../../README.md#gmail-setup)) | State of that review |
| Trello | Tasks only | Launch: no personal data on cards ([rule](../../CLAUDE.md)) | That none is there |
| Anthropic | Code, and whatever an AI coding session reads | Claude Code is set up in this repository. It can read the database through [.mcp.json](../../.mcp.json) | Plan terms, and that real records are not read |
| Email service | Addresses and account emails | Planned, not in the code. Resend is preferred ([CLAUDE.md](../../CLAUDE.md)) | Choice and agreement before launch |

The privacy page names Supabase, Vercel and Google.
