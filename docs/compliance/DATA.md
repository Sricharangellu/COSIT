# Data, access and suppliers

"Live", "Draft", "Switched off" and "Planned" are explained in the [README](README.md).

## Data held

Columns are in `supabase/migrations/`; [DATABASE_SCHEMA.md](../architecture/DATABASE_SCHEMA.md) describes the tables.

| Tables | Personal data | About whom | Why | State |
| --- | --- | --- | --- | --- |
| Supabase Auth | Email, password (kept by Supabase), name given at sign-up | User | Sign-in | Live |
| `profiles` | Name, headline, location, **work authorization**, target rate | User | Own profile | Live |
| `contacts` | Name, title, email, phone, LinkedIn address, notes, tags, source, follow-up date | **Other people** | Remember recruiters and hiring managers | Live |
| `companies`, `jobs`, `submissions`, `tasks` | Rates, stages and free text that can name anyone. Draft: also email, phone and address of a company, how the user rates a vendor, and the reason for a second submission | User and others | Track the job search | Live |
| `job_events` | What changed on jobs and submissions, when and by whom: status, rate, and the names of vendors and recruiters on that day | User and **other people** | History | Draft |
| `saved_views` | Name, filters, sorting and columns of a list. The filters can hold what the user typed, such as a person's name | User, and people they search for | Open a list again | Draft |
| `link_reads` | When a user had a job link read. Never which link | User | Limit of 20 an hour and 100 a day | Draft |
| `auth_tries` | Keyed codes of the IP address and of the email or account number, with a count and a time. Unreadable without the server's key | Anyone who tries to sign in | Limit tries | Draft, and off until the owner switches it on |
| `activities` | Notes, calls, meetings and synced emails | User and **other people** | History | Live |
| `gmail_connections` | Google address, encrypted token, sync times, last error | User | Gmail, optional | Live |
| `gmail_suggestions` | Address and name of people and programs in the user's mail, with title, company and phone if found: [details](#what-a-check-for-suggestions-stores) | **People who are not saved as contacts** | Suggest contacts from Gmail | Live |
| `page_filters` | The date filter last used on Contacts and on "Suggested from Gmail" | User | Open the page as it was left | Live |
| `workspaces`, `workspace_members`, `audit_logs` | Who belongs where. The log names deleted and merged contacts, and deleted companies. Draft: also the titles of deleted jobs | User and **other people** | Separation, history | Live |
| `app_errors` | None by design: place, code, reference | Nobody | Find errors | Live |
| `invitations`, recruiting and finance tables | Emails, candidates' work status and checks, pay, invoices | Staff and **candidates** | Staffing companies | Switched off, but the tables are live: see [below](#company-features) |
| Resumes, facts, preferences, scores, questions | Resume files and text, career, wishes | User, and people they mention | Full job search | Switched off. The tables are not in the live database |
| Technical data, in no table of ours | Sign-in cookies, a time zone cookie ([timezone-sync.tsx](../../src/components/timezone-sync.tsx)), and a cookie with the user id while connecting Gmail ([start](../../src/app/auth/google/start/route.ts)). IP address, browser and visited addresses, which include **text typed into the contact search**. Draft: also the words of the search page and of the searches and filters of every list, such as a recruiter's email or phone. The search panel at the top keeps its words out of addresses. Owner must confirm what Supabase and Vercel record | User, and people they search for | Sign-in, running the site | Live |

**People who never signed up.** Users enter contacts and candidates. A check of Gmail also stores people nobody has saved. COSIT tells
none of them, and has no written way to answer them if they ask what is stored or want it deleted. The
[terms](../../src/app/terms/page.tsx) make the user responsible for having the right to store it. A lawyer should say whether that is enough,
also for the people that a check finds by itself.

**Sensitive text.** Work authorization can reveal immigration status. Free text can hold anything.

### Company features

`COSIT_COMPANIES` only hides the pages. The tables and functions are in the live database, and any signed-in user can call them through
Supabase's API, for example `create_workspace` and `invite_member` ([workspaces.sql](../../supabase/migrations/20261223000000_workspaces.sql)).
So these tables can hold data today. Row-level security and the role checks apply all the same.

### Gmail

Only if a user connects it, and only if three settings exist ([gmail.ts](../../src/lib/gmail.ts)). They exist on live:
[connecting worked](../releases/2026-12-29-launch.md#checks). The Google app is still in "Testing". Only the Google accounts listed there can
connect, and everyone must connect again every 7 days.

The permission is `openid`, `email` and `gmail.readonly`. The last one allows reading whole emails. COSIT cannot send, change or delete any with it.
All of this is live since Dec 29, 2026. It was not compared with a real mailbox yet.

| | |
| --- | --- |
| Asks Google for | Headers: From, To, Cc, Subject, Date, List-Unsubscribe, Precedence and Auto-Submitted. For suggestions, also **the whole email of likely recruiters** |
| Comes along unasked | Message and thread number, time, labels, and **maybe a short preview of the text**, because the code does not limit the other fields. Not checked on a real response |
| Sync: which emails | Exchanged with saved contacts, about 200 each time. 90 days back for each new contact or address, later from where it stopped, with one day read again |
| Suggestions: which emails | The newest 200 of the period the user chooses, which can be all time. 30 days if they choose nothing. Promotions, social, forums and chats are left out |
| Suggestions: stored | [One row per person or program](#what-a-check-for-suggestions-stores) |

**Reading the text.** A check opens up to 60 emails, at most two from each sender ([gmail-sync.ts](../../src/lib/gmail-sync.ts)).
It leaves out senders that look like programs. It opens an email from a private address, such as gmail.com, only if its subject is about a job.
It looks for a name, title, company and phone number with fixed rules, not with AI ([recruiters.ts](../../src/lib/recruiters.ts)). Neither the
text nor the subject of these emails is stored or logged.

**Stored for each synced email.** "Email to" or "Email from" with the saved contact's name, the subject, the time, a link with
the user's own Google address and the thread number, and the message number ([gmail-parse.ts](../../src/lib/gmail-parse.ts)).

**Never stored:** the text of an email, a preview of it, attachments, labels, and the full list of sender and recipients.

**Sent to Google:** the email addresses of saved contacts, as a search in the user's own mailbox. When connecting, also the email the user signs
in to COSIT with, as a hint.

**The token.** The app encrypts the long-lived token with AES-256-GCM before it saves it. The key, `GMAIL_TOKEN_KEY`, is in Vercel, not in the
database. The test is [gmail.test.ts](../../src/lib/gmail.test.ts). Short-lived tokens are not stored.

**Disconnecting** deletes the token and asks Google to end the access. If Google does not confirm, COSIT says so. **Emails already
logged stay** as activities ([gmail-actions.ts](../../src/app/app/gmail-actions.ts)).

#### What a check for suggestions stores

In `gmail_suggestions` ([migration](../../supabase/migrations/20261226300000_gmail_suggestions.sql)). One row for each address:

- the address and the sender's name as they came;
- name, title, company and phone, if found, and where title and company come from;
- what COSIT takes the sender for, how sure it is, why someone was left out, and the time of the check.

This includes **people and programs that are not shown** as suggestions, and people the user only wrote to. No other user can read the rows,
tested in [rls_test.sql](../../supabase/tests/rls_test.sql). The owner can, [like everything](#who-has-access).

### The privacy page

The [page](../../src/app/privacy/page.tsx) names Supabase, Vercel and Google. The version on live describes the live code: what Gmail reads and keeps, what stays in the
internal log, and that addresses in logs can hold search words.

**The draft does more than the live page says.** Its own version of the page, in the same code, says that:

- the title of a deleted job stays in the internal log, like the names of deleted contacts and companies;
- saved views are stored, with the words in their filters;
- COSIT's server opens a job link that someone pastes, and what that site sees;
- filters, not only searches, are part of page addresses.

So the new text goes live together with that code. No lawyer has reviewed it, as far as recorded.

### Reading a job link

Draft. Only when a user pastes a link, COSIT's server opens that page and the site's `robots.txt` ([fetch-page.ts](../../src/lib/link-reader/fetch-page.ts)).
The site sees the server's IP address, the time, the address of the page, and `COSIT-LinkReader/1.0` with COSIT's own address. It gets no name, account, cookie or
language of the user. A link that holds a personal code passes that code on, as opening it in a browser would.

The page is read for the form and not kept. What the user saves in the form is kept as a job, with the link. The link is not logged. How the reader is limited is in
[EDD.md](../architecture/EDD.md#reading-a-job-link).

## How long, and how it is deleted

What a user records is never deleted because of its age. An unused account stays until someone asks.

| Data | Kept until |
| --- | --- |
| Companies, contacts, jobs, submissions, tasks, activities | The user deletes them (the delete actions in [src/app/app](../../src/app/app)). A submission that was sent stays, and so do its job and its vendor: on live the app refuses, in the draft the database refuses for the submission and its job. In the draft its recruiter stays too and can only be archived. **The name of a deleted contact or company stays in `audit_logs`** until the account is deleted ([workspace_crm.sql](../../supabase/migrations/20261224000000_workspace_crm.sql)). In the draft also the title of a deleted job ([submission_integrity.sql](../../supabase/migrations/20261230000000_submission_integrity.sql)) |
| `job_events` (draft) | The job is deleted, or the account. The history of a deleted submission goes with it, except for one line on the job with the vendor's name |
| `saved_views` (draft) | The user deletes the view, or the account is deleted |
| `link_reads` (draft) | About a day: each reading of a link, by anyone, first removes older times. Without one they stay longer. Deleted with the account |
| `auth_tries` (draft) | About a day: later tries, by anyone, remove older rows. Without one they stay longer. Not linked to the account, so deleting it does not remove them earlier |
| Job search, switched off: resumes, versions in use, scores | The account is deleted ([job_search.sql](../../supabase/migrations/20261227000000_job_search.sql), [resume_files.sql](../../supabase/migrations/20261229000000_resume_files.sql)) |
| Gmail token | The user disconnects, or the account is deleted |
| `gmail_suggestions` | The user saves that person, disconnects Gmail, connects another mailbox, or the account is deleted. Rows that no check updated for 90 days go **at the next "Sync now" or the next check that succeeds**, not by themselves: without either they stay longer, but are not shown |
| `page_filters` | The next choice replaces it. Deleted with the account |
| `app_errors` | 30 days, removed when the next error is stored |
| Vercel's log | About an hour on the free plan, by the [runbook](../engineering/RUNBOOK.md). For errors that COSIT handles, it holds only place, code and reference ([log.ts](../../src/lib/log.ts)). Next.js can still log the message of an unhandled one, which can quote what someone typed |
| Gmail sign-in cookie | 10 minutes, or until Google sends the user back |
| Backups (built, not installed) | 30 days, on the owner's Mac and in the folder for the second copy, encrypted. Longer: the newest three, the one last opened with the private key, and all of them while [an alert is open](../engineering/RUNBOOK.md#what-happens-every-day). Those made by hand stay until the owner deletes them |
| Time zone cookie | One year after the last visit, in the browser |
| Sign-in cookies, and technical data at Supabase and Vercel | Owner must confirm |

**Deleting an account.** There is no button. The user writes to support, and the owner deletes the user in Supabase. The database then
removes the personal records:

- Contacts, submissions and the workspace: tested in [crm_upgrade_after.sql](../../supabase/tests/crm_upgrade_after.sql).
- The profile and the Gmail connection go by foreign key ([init.sql](../../supabase/migrations/20261221000000_init.sql),
  [gmail.sql](../../supabase/migrations/20261221010000_gmail.sql)). The suggestions go with the connection, and the
  [date filter](../../supabase/migrations/20261226400000_page_filters.sql) with the account. No test deletes an account to prove these. That
  the suggestions go with the connection is tested in [rls_test.sql](../../supabase/tests/rls_test.sql).
- The job search tables: tested in [job_search_test.sql](../../supabase/tests/job_search_test.sql) and
  [resume_files_test.sql](../../supabase/tests/resume_files_test.sql).

An organization's records and its log, with email addresses, stay. Google is not told, so a connected user should disconnect first. The steps
are not written down, and nothing tracks the promised 30 days.

**Taking data along.** Live: contacts as CSV ([route](../../src/app/app/contacts/export/route.ts)). Draft: also submissions
and jobs as CSV. Switched off: everything as a ZIP ([route](../../src/app/app/export/route.ts)), with the Gmail suggestions and, in the draft, the saved views. The ZIP
leaves out the `audit_logs` entries, the date filter and the times of link readings.

## Who has access

| Who | To what | Limited by |
| --- | --- | --- |
| Visitor | No tables. The live database lets anyone with the site's public key ask whether COSIT works, and report an error as a place and a code from fixed lists | [rls_test.sql](../../supabase/tests/rls_test.sql), [monitoring_test.sql](../../supabase/tests/monitoring_test.sql) |
| User | Own records | Row-level security |
| Member of an organization (pages switched off, API live) | Its records, by role | [workspaces_test.sql](../../supabase/tests/workspaces_test.sql) |
| The app | What the signed-in user may see. It has no service-role key | [server.ts](../../src/lib/supabase/server.ts) |
| **The owner** | **Everything**, through the Supabase dashboard: also notes and, together with the key in Vercel, Gmail tokens | Only by the owner's own conduct |
| AI coding tools | The repository and the live database. The connection in `.mcp.json` is read-only, which still includes reading records. **Commands run with the owner's sign-in can still change the database** | [.mcp.json](../../.mcp.json). [settings.json](../../.claude/settings.json) asks first for the known commands, such as `supabase db push` |
| Suppliers | See below | Their contracts |

Owner must confirm: that nobody else has an account at these suppliers, and two-step sign-in on each of them and on the email account that
can reset them.

## Suppliers

| Supplier | Receives | Known | Owner must confirm |
| --- | --- | --- | --- |
| Supabase | All stored data, sign-in. Its built-in service sends the account emails | Checked by the project lead on Dec 28, 2026: both projects are in us-east-1. [Backups made by hand](../product/PROJECT_STATUS.md#live-database), kept on the owner's Mac, with all stored data in them | Plan of the live project (believed to be free), data processing agreement, security report |
| Vercel | All traffic, server logs, settings with keys. It also handles the text of the opened emails for a moment, because the app runs there | Hosts the app | Region, plan terms, data processing agreement |
| GitHub | Code, issues, test runs with invented data | No customer data belongs there ([rule](../../.claude/rules/security.md)) | That none is there |
| Google | Gmail searches and tokens, for users who connect | The app is in "Testing". Public use of `gmail.readonly` needs Google's review ([README](../../README.md#gmail-setup)) | State of that review, and that it covers reading the text of emails |
| Trello | Tasks only | No personal data belongs on cards ([rule](../../CLAUDE.md)) | That none is there |
| Anthropic | Code, and whatever an AI coding session reads | Claude Code is set up in this repository. It can read the database through [.mcp.json](../../.mcp.json) | Plan terms, and that real records are not read |
| Email service | Addresses and account emails | Planned, not in the code. Resend is preferred ([CLAUDE.md](../../CLAUDE.md)) | Choice and agreement before others are invited |
