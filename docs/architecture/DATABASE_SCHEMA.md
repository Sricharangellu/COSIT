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
| `job_events` | History of stages, statuses and resumes used | that person | a trigger |
| `gmail_suggestions` | Results of the last 90 days of checks for contacts in Gmail, without text or subject | that person | that person |
| `page_filters` | The date filter that each page remembers | that person | that person |
| `app_errors` | Errors of the last 30 days, without personal data | the owner, in the dashboard | `record_error()` |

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
5. Tests in `supabase/tests/` for another workspace, a role without access, and `anon`.
6. The row type in `src/lib`, and a line in this file.

Never edit a migration that is on `main` or applied anywhere. Give a new one a version that no open pull request uses.
