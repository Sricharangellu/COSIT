# COSIT database

A map of the tables after all migrations on the release branch. The SQL in `supabase/migrations/` is the source of truth; look
there for columns and rules. The live database may be behind: see [PROJECT_STATUS.md](../product/PROJECT_STATUS.md).

"Read" and "write" name the permission that row-level security asks for. "Functions" means nobody writes the table directly.

| Table | Holds | Read | Write |
| --- | --- | --- | --- |
| `profiles` | One person's details and plan | that person | that person, not `plan` |
| `gmail_connections` | Encrypted Gmail token and sync times | that person | that person |
| `workspaces`, `workspace_members` | Workspaces and who is in them | members | functions |
| `roles`, `permissions`, `role_permissions` | What each role may do | signed-in users | migrations |
| `invitations` | Hashed invitation secrets | `members.manage` | functions |
| `audit_logs` | Who did what | `audit.read` | functions |
| `companies`, `contacts`, `tasks`, `activities` | CRM | `crm.read` | `crm.write` |
| `jobs`, `submissions` | Jobs and who was sent, by whom | `recruiting.read` | `recruiting.write` |
| `candidates` | Candidate details on top of a contact | `recruiting.read` | `recruiting.write` |
| `candidate_checks` | The five checks, with evidence | `recruiting.read` | functions |
| `interviews`, `offers` | Steps of a submission | `recruiting.read` | `recruiting.write` |
| `placements` | Accepted work | `recruiting.read` | functions |
| `placement_terms` | Rates from a given day | `finance.read` | functions |
| `work_entries` | Hours and fees | `finance.read` | functions |
| `invoices`, `invoice_lines`, `payments`, `expenses` | Billing records | `finance.read` | functions |
| `split_agreements`, `split_shares` | Who shares revenue | `finance.read` | functions |
| `allocations`, `allocation_lines`, `allocation_items` | Shares worked out from an agreement | `finance.read` | functions |
| `resumes`, `profile_facts`, `search_preferences`, `interview_questions` | Personal job search | that person | that person |
| `resume_versions`, `job_scores` | Fixed records: added, never changed | that person | that person, add only |
| `job_events` | History of jobs and their submissions, with the person | that person | triggers |
| `gmail_suggestions` | Results of the last 90 days of checks for contacts in Gmail, without text or subject | that person | that person |
| `page_filters` | The date filter that each page remembers | that person | that person |
| `saved_views` | Filters, sorting and columns under a name | that person | that person; the default with `set_default_view()` |
| `link_reads` | When a person had a link read, for the limit. Never which link | nobody | `take_link_read()` |
| `auth_tries` | Tries to sign in, sign up, reset and change a password, as keyed codes. Not linked to a person | nobody | `take_auth_try()` |
| `auth_limit_key` | One row that switches these limits on: a digest of the proof the server sends | nobody | the owner, in the dashboard |
| `app_errors` | Errors of the last 30 days, without personal data | the owner, in the dashboard | `record_error()` |

Four views are flat lists for tables, the board and CSV files. They read with the rights of the person (`security_invoker`), so the access
rules of the tables below them decide.

| View | Adds to its table |
| --- | --- |
| `submission_list` | Names of job, company, vendor and recruiter, kinds of activity, last activity, and `submission_number`: 1, 2, 3 for the same job and vendor |
| `job_list` | Company, site of the link, number of submissions and of sent ones |
| `company_list` | Recruiters who are not archived, submissions through it, open ones (not hired, rejected or withdrawn), last activity |
| `contact_list` | Company, submissions as the recruiter, last activity |

A role in an organization that sees companies and contacts but no recruiting (Finance, Member) reads 0 submissions there, not an error.

The personal job search is described in [JOB_SEARCH_DATA.md](JOB_SEARCH_DATA.md).

## How they connect

```
workspace ─┬─ members ── role ── permissions
           ├─ company ── contact ── candidate ── checks
           ├─ job ── submission ─┬─ interviews
           │                     └─ offer ── placement ── terms ── work entries ── invoice ── payments
           └─ split agreement ── shares ── allocations
```

Tasks and activities can link to a company, contact, job or submission.

`contacts.gmail_read_at` says up to when Gmail was read for that address. A trigger empties it when the address changes or another Gmail
account is connected; then the next sync looks back 90 days.

## One active submission per job and vendor

For personal workspaces, since `20261230000000_submission_integrity.sql`:

- **Active** is every status except `rejected` and `withdrawn`. A direct application, without a vendor, is a route of its own.
- A second active submission gets `23505`. The trigger `submissions_one_active` decides, one save at a time per job, and unique indexes stand
  behind it. The rule also holds when a closed one is reopened, the vendor changes, or a vendor is deleted.
- The job of a submission never changes (`P0001`). Its history belongs to the job too.
- A submission with a date sent cannot be deleted. The date can be removed only together with setting the status back to `prospect` (`P0001`
  otherwise), and then it can: that is how a mistake is corrected. The history keeps the change, and one line stays on the job after the
  deletion. Deleting the job then deletes its history too.
- **Exception:** `duplicate_of` names the active submission on the same route and `duplicate_reason` says why (3 to 500 characters). Neither can
  change later. Another vendor ends the exception. If the original is deleted, the reason stays. One submission has at most one active exception.
- `P0001` means that the message is written for the person, for example when the original was closed meanwhile.
- Organizations cannot have exceptions. Their rule is `submissions_job_candidate_uniq`: a candidate once per job.

## History

`job_events` is for personal workspaces. Organizations have `audit_logs`. Only triggers write it, and nobody can change it.

| `kind` | `old_value`, `new_value` |
| --- | --- |
| `stage` | Stage of the job |
| `status`, `rtr`, `follow_up` | The value itself |
| `rate` | `65.00 hourly` |
| `vendor`, `recruiter` | The name on that day. "a deleted company" or "a deleted contact" when the record was deleted |
| `resume` | Id of the resume version |
| `notes` | Both empty: that they changed, never the text |
| `override` | The reason of an exception |
| `deleted` | On the job: vendor and last status of a deleted submission |
| `contacted` | `yes` or empty |
| `rtr_expiry` | The day |
| `sent_on` | Time sent in UTC: `2026-12-30T15:00:00Z`. Set, corrected or removed |
| `interview` | State and time in UTC: `scheduled 2027-01-05T15:00:00Z` |

`actor_id` is empty for entries from before that migration. A deleted job is in `audit_logs` as `job.deleted`, with its title.

## Stage of a submission

`submissions.pipeline_stage` is a generated column. Nobody can write it; `status`, `rtr` and `contacted_at` decide.

| Stage | Comes from |
| --- | --- |
| `new` | `prospect`, RTR not requested, not contacted |
| `vendor_contacted` | `prospect`, and `contacted_at` is set or RTR is declined |
| `rtr_pending`, `rtr_signed` | `prospect` with that RTR |
| `submitted` | `submitted` or `screening` |
| `interview`, `offer`, `hired`, `rejected`, `withdrawn` | `interviewing`, `offer`, `accepted`, `rejected`, `withdrawn` |

`rtr_expires_on` belongs to a signed RTR. The app empties it when the RTR is no longer signed; the database does not check that, because the
version of the app before it does not know the column.

## Deleting an account

`delete_my_account()` deletes the caller, with the personal workspace and everything in it, in one transaction. It needs a password typed in the last two minutes
(`amr` in the token) and a live session. It refuses (`CD001`) who is or was in an organization, or is named in a commission.

A new table needs nothing extra if its `workspace_id` or `user_id` has a foreign key with `on delete cascade`. A new column that says **who is owed or decided
something** in an organization belongs into the check of that function. A lock on an organization's workspace must not be added to it without a new order of locks.

## Vendors and recruiters

- `companies.relationship`: `active`, `preferred`, `paused`, `avoid`, or empty for not set.
- `archived_at` on companies and contacts hides them from lists and choices. Submissions and history stay.
- In a personal workspace a contact who is the recruiter of a sent submission cannot be deleted (`P0001`). `merge_contacts()` still works, because
  it moves the submissions first. Deleting the workspace or the account works too.
- In **every** workspace a company that is the vendor of a sent submission, or the client of its job, cannot be deleted (`P0001`, trigger
  `companies_keep_sent`). Changing the client on the job by hand still works: that corrects a mistake.
- When a contact changes company, a note goes to the contact and the old company. Submissions keep the vendor they were sent through.
- `similar_companies()` warns about the same name, the same website or a similar name. It never blocks. `site_key()` reduces an address to its
  site for it.

## Jobs that look alike

`match_jobs()` returns up to five jobs of the person with 55 points or more, and the reasons. It never blocks. The weights are in a comment above
the function. Descriptions are read only for the 20 most likely jobs. `similar_jobs()` stays until a later release, because the running
version calls it.

## Search, saved views and link reading

- `search_all(query, stages, limit)` looks through the person's own jobs, companies, contacts and submissions, never through an organization.
  Every word must appear in the record. `total` counts the whole group, and vendors and other companies are two groups. There is no text index:
  row-level security keeps PostgreSQL from using one.
- `take_link_read()` allows 20 links an hour and 100 a day for each person. Each call first deletes the times older than a day, also those of
  others.
- `saved_views.query` is the part of an address after "?". `user_id` and `is_default` cannot be given when adding one. A page has one default at
  most, also for two calls at the same moment.

## Roles

| Role | CRM | Recruiting | Finance | People | Billing |
| --- | --- | --- | --- | --- | --- |
| Owner | write | write | write | yes | yes |
| Admin | write | write | write | yes | no |
| Recruiter | write | write | no | no | no |
| Finance | read | no | write | no | no |
| Member | write | no | no | no | no |

## Rules for a new table

1. `workspace_id` that cannot be null, or `user_id` if it belongs to one person.
2. Row-level security on, with policies for each operation it needs.
3. Composite `(id, workspace_id)` foreign keys to its parents.
4. No access for `anon`. If rules must not be skipped, no direct writes: use a function that checks the permission.
5. A view has `security_invoker = true`. `src/lib/types.ts` and `scripts/check-types.mjs` know its columns.
6. Tests in `supabase/tests/` for another workspace, a role without access, and `anon`.
7. The row type in `src/lib`, and a line in this file.

Never edit a migration that is on `main` or applied anywhere. Give a new one a version that no open pull request uses.
