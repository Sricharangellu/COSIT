# COSIT product requirements

**Status: draft, written from the existing code, README and issues. The owner has not approved it yet.**

What COSIT is for and what it must do. How it is built is in [EDD.md](../architecture/EDD.md); what is finished is in
[PROJECT_STATUS.md](PROJECT_STATUS.md). Items marked **Open** need the owner's decision.

## Vision

One platform for contract work, with two experiences: job seekers track who they know and where they were sent, and small staffing
companies run recruiting and finance. Decided Dec 23, 2026: both are supported, and COSIT launches to **job seekers first**.

| | Job seekers | Small staffing companies |
| --- | --- | --- |
| Where | `/app`, the personal workspace | `/w/<id>`, an organization's workspace |
| Manage | Applications, vendors, contacts, follow-ups, offers | Clients, candidates, submissions, placements, finance |
| Access | Only that person | Five roles |
| Shared | Accounts, contacts, companies, jobs, submissions, tasks, activity log | the same |

Neither side sees the other's records.

## Users

| User | Problem | What COSIT gives them |
| --- | --- | --- |
| Job seeker, first of all a US IT consultant working through staffing vendors | Loses track of which vendor submitted them where. Two vendors submitting to one client can cost them the job | One record per real job, many submissions, and a duplicate warning |
| Recruiter at a small staffing company | Candidates, checks and submissions are spread over spreadsheets and email | Candidates, checks, submissions, interviews, offers and placements in one workspace |
| Owner or admin of that company | Colleagues need access to some records, not all | Workspaces, invitations and five roles |
| Finance at that company | Hours, invoices, commissions and splits are worked out by hand | Records calculated and locked in the database |

## Scope

**MVP, personal job search:** accounts, password reset and profile, companies, contacts, jobs, submissions with duplicate warning,
pipeline, tasks, activity log, dashboard, optional read-only Gmail connection.

**In the code but hidden at launch, organizations:** workspaces and roles, shared CRM with import and merge, recruiting, finance.
Decided Dec 23, 2026. `COSIT_COMPANIES=on` opens it. Contact import is hidden with it.

**Next after the release:** contact export for job seekers, so they can take their data with them.

**After that, for all job seekers** (owner, Dec 24, 2026): the full job search, from discovery to interview. The plan is in
[JOB_SEARCH_PHASE_A.md](JOB_SEARCH_PHASE_A.md).

**Later:** the rest of #9 (bulk actions, pipeline drag and drop, import on the personal pages), communication, billing, WhatsApp Business, AI, Outlook, calendar, browser extension, mobile app. The order is in
[PROJECT_STATUS.md](PROJECT_STATUS.md).

**Not planned:** moving money, running payroll, tax advice, deciding work eligibility, unsolicited bulk messages.

## Main journeys and acceptance criteria

1. **Track a submission.** Add a vendor, a contact and a job, then two submissions through different vendors.
   - The same vendor cannot be added twice to one job.
   - When both are marked submitted, the job shows a duplicate warning.
2. **Follow up.** Log a call and add a task.
   - The contact's last contacted time updates. A note does not change it.
   - Due dates use the user's own time zone: a task due today is not overdue before its time.
3. **Avoid duplicate contacts.** Save a contact with the name and email of an existing one.
   - A warning appears before saving. The user can open the existing contact or save anyway.
4. **Connect Gmail.** Consent, then sync.
   - The sync reads only message headers. The search for new contacts also opens up to 60 emails from company addresses or about jobs, to find a signature, and keeps no text. Syncing twice never logs an email twice. Disconnecting removes the stored token.
5. **Work as a team.** Create an organization and invite a colleague with a role.
   - The link works once, for 7 days, for the invited and confirmed email only.
   - A person sees only the workspaces they belong to, and only the areas their role allows.
6. **Place a candidate.** Check, approve, submit, interview, offer, place.
   - Approval needs all five checks with evidence. Nobody is approved automatically.
   - A submission needs a signed right to represent, the candidate's agreement to that job and rate, and eligibility confirmed
     for that job.
7. **Bill for a placement.** Set rates, enter and approve hours, invoice, record payment.
   - Approved amounts never change. Mistakes are cancelled with a reason and entered again.
   - An invoice cannot be paid beyond its total.

## Rules for every feature

- **Private:** no user or workspace can read or change another's records, even with a guessed id.
- **Honest:** the app never claims that an email was sent or a call was made unless it did it.
- **Accessible:** forms work by keyboard, errors are announced and shown at the field. Target: WCAG 2.2 AA (**Open**, not audited).
- **Usable on a phone:** no page scrolls sideways, except a board made to.
- **Works without extras:** Gmail, and later AI, can be off without breaking anything.

## Plans

Free during the beta. The landing page announces Pro at $9.99 and Premium at $19.99 per month as "coming soon".
Neither can be bought yet.

## Assumptions and open questions

- **Open: success measures.** Suggested: people who record a submission in their first week, people still active after four
  weeks, and duplicate submissions caught. Nothing measures these today.
- **Open: plans for organizations.** The announced prices describe a personal plan.
- **Open: competitor and market research.** None is recorded in this repository.
- **Open: default employment type** of a new job, now Contract (issue #6).
- Gmail stays on at launch as early access. Without Google's verification of the restricted `gmail.readonly` scope, Google shows a
  warning and allows 100 users over the lifetime of the Google project. Apply for verification before that.
