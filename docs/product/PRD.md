# COSIT product requirements

**Version 1.1, from the owner, Jan 1, 2027. This is the source for all planning.** Version 1.0 of Dec 29, 2026 replaced the earlier draft.
Section 22 lists what version 1.1 changed.

- **Sections 1 to 20** are the owner's text. Change them only when the owner decides so, and raise the version.
- **Section 21** keeps what the earlier draft said and version 1.0 does not mention.
- **Section 22** holds the owner's decisions of Jan 1, 2027 (version 1.1). Where it differs from an earlier section, section 22 counts.
- What exists, what is missing, the order of work and the open decisions are in [ROADMAP.md](ROADMAP.md). How it is built is in
  [EDD.md](../architecture/EDD.md), and what is live in [PROJECT_STATUS.md](PROJECT_STATUS.md).

**Product:** COSIT. **Category:** vendor-centric job opportunity and submission management platform. **Primary objective:** help users capture
job opportunities, manage multiple recruiting vendors, track submissions independently, and understand their complete recruitment pipeline.

**Words used in the code:** a tenant is a *workspace* (each person has a private one), a vendor is a *company* of the type "Staffing vendor", and
a recruiter is a *contact*.

## 1. Product vision and objectives

COSIT must provide a centralized platform for managing job opportunities and their associated vendor submissions.

Unlike conventional job application trackers, COSIT must recognize that one job opportunity can reach a candidate through multiple recruiting vendors.

### Core product principles

1. One job can have multiple vendor submissions.
2. Each vendor submission is an independent record.
3. Duplicate submissions for the same job-vendor combination are prevented by default.
4. Job information is centralized and reusable.
5. Submission history is preserved independently.
6. Job capture must be fast and user-confirmed.
7. Search and filtering must work across the entire platform.
8. Analytics must reflect actual recorded outcomes.
9. AI recommendations must be explainable and evidence-based.
10. User data must remain private and secure.

## 2. Core data model and relationships

The application must maintain a clear distinction between job opportunities, vendors, recruiters, and submissions.

### 2.1 Job entity

A job represents a unique employment opportunity.

Required and supported fields:

- Job ID.
- Job title.
- Hiring company/client.
- Job description.
- Job posting URL.
- External job reference ID.
- Location.
- Work arrangement: Remote, Hybrid, On-site.
- Employment type.
- Required skills.
- Preferred skills.
- Experience requirements.
- Salary or budget range, when available.
- Date discovered.
- Job source.
- Job status.
- Created and updated timestamps.

### 2.2 Vendor entity

A vendor represents a recruiting company or staffing agency.

Fields:

- Vendor ID.
- Vendor company name.
- Website.
- Company contact information.
- Address.
- Relationship status.
- Notes.
- Associated recruiters.
- Created and updated timestamps.

### 2.3 Recruiter entity

Recruiters must be independently manageable and associated with vendors.

Fields:

- Recruiter ID.
- Recruiter name.
- Vendor ID.
- Email.
- Phone.
- LinkedIn URL.
- Position.
- Notes.
- Contact history.
- Created and updated timestamps.

### 2.4 Submission entity

A submission represents a specific job opportunity being handled through a particular vendor.

Fields:

- Submission ID.
- Job ID.
- Vendor ID.
- Recruiter ID.
- Submission date.
- Rate.
- Rate type.
- RTR status.
- RTR expiry date.
- Submission status.
- Interview information.
- Offer information.
- Follow-up date.
- Notes.
- Created and updated timestamps.

### 2.5 Relationship architecture

```
tenant ──owns──> job ──requires──> job skill
   │              └──receives──> submission ──records──> activity
   └──owns──> vendor ──handles──> submission
                 └──has──> recruiter ──manages──> submission
```

| Entity | Fields in the diagram |
| --- | --- |
| Job | id, title, company, description, url, external_reference |
| Vendor | id, company_name |
| Recruiter | id, vendor_id, name, email |
| Submission | id, job_id, vendor_id, recruiter_id, status, rate, submission_date |
| Activity | id, submission_id, event_type, description, created_at |

**Important database rule:** Enforce one active submission per tenant, job, and vendor combination by default. Do not rely exclusively on frontend duplicate checks.

## 3. Job capture and quick entry

### 3.1 URL-based job capture

Users must be able to paste a job posting URL to create a job record.

Required functionality:

- Accept supported job posting URLs.
- Extract available job information.
- Identify the job title and hiring company.
- Extract job description and requirements when accessible.
- Identify location and work arrangement when available.
- Extract the external reference ID when available.
- Display extracted fields in a review interface.
- Allow users to correct, remove, or edit extracted fields.
- Require explicit confirmation before saving.
- Display extraction errors and missing information.
- Allow manual completion of unavailable fields.

**Critical requirement:** Never automatically create a job record from extracted information without user confirmation.

### 3.2 Manual job creation

Provide a quick-add form.

Support:

- Essential fields during initial entry.
- Optional fields.
- Additional information after creation.
- Form validation.
- Draft entry where appropriate.
- Duplicate detection before saving.

### 3.3 Job duplicate detection

Identify potential duplicate jobs using normalized information:

- Job title.
- Hiring company.
- Job description.
- Job URL.
- External reference ID.

Normalize text, URLs, company names, and other identifying information before comparing records.

Use weighted matching rather than relying exclusively on exact matches.

Display:

- Possible matching job.
- Matching fields.
- Match explanation.
- Existing vendor submissions.
- Existing job status.

Allow the user to open the existing job or explicitly continue creating another record.

Do not automatically merge or delete records.

## 4. Vendor and recruiter management

### Vendor management

Provide a dedicated vendor directory.

Required features:

- Create, edit, and archive vendors.
- View vendor profiles.
- Manage vendor contact information.
- Associate multiple recruiters with one vendor.
- View all jobs handled by a vendor.
- View all submissions through a vendor.
- View submission history.
- Add internal notes.
- Search and filter vendors.
- Identify duplicate vendor records.

### Recruiter management

Required features:

- Create and edit recruiter profiles.
- Associate recruiters with vendors.
- Track recruiter contact information.
- View recruiter-associated submissions.
- Maintain recruiter-specific notes.
- Record interactions.
- Search recruiters globally.
- Support recruiter changes without losing submission history.

## 5. Vendor submission management

### 5.1 Multiple vendor submissions

The same job can be submitted through multiple vendors.

Example:

| Job           | Vendor   | Status      |
| ------------- | -------- | ----------- |
| Data Engineer | Vendor A | Submitted   |
| Data Engineer | Vendor B | Interview   |
| Data Engineer | Vendor C | RTR Pending |

Each submission must maintain independent information.

### 5.2 Duplicate submission prevention

Before creating a submission:

1. Identify the job.
2. Identify the selected vendor.
3. Check for existing submissions using the same job-vendor combination.
4. Check the current submission status.
5. Display a warning if a duplicate is detected.
6. Provide access to the existing submission.
7. Allow the user to update the existing record.
8. Allow cancellation.
9. Require an explicit override and reason for exceptional duplicate creation.

Required warning:

**Possible duplicate submission**

This job already has a submission through this vendor.

Review the existing submission before creating another one.

**Data Engineer**

Vendor A · Submitted

Existing submission details and current status

Open existing submission

Cancel

*Illustrative warning design. The actual application must provide working actions.*

### 5.3 Exceptional duplicate submissions

Allow exceptional duplicates only when:

- The user explicitly chooses to override.
- A reason is provided.
- The override is recorded in the audit history.
- Existing submissions remain unchanged.
- The user can distinguish the exceptional record from the original.

### 5.4 Submission activity history

Maintain an independent timeline for every submission.

Record events such as:

- Submission created.
- Vendor contacted.
- RTR requested.
- RTR signed.
- Submission completed.
- Status changed.
- Interview scheduled.
- Interview completed.
- Offer received.
- Submission rejected.
- Submission withdrawn.
- Follow-up completed.
- Notes updated.
- Duplicate override performed.

Every important event should include its timestamp and responsible user.

## 6. Kanban board and pipeline management

### 6.1 Default pipeline

1. New Opportunity
2. Vendor Contacted
3. RTR Pending
4. RTR Signed
5. Submitted
6. Interview
7. Offer
8. Hired
9. Rejected
10. Withdrawn

### 6.2 Pipeline functionality

- Drag-and-drop stage changes.
- Alternative stage-change menu.
- Keyboard-accessible interactions.
- Customizable pipeline stages.
- Configurable stage ordering.
- Stage-specific requirements where appropriate.
- Confirmation for important transitions.
- Complete stage-change history.
- Filtering and sorting.
- Consistent data between Kanban and list views.

### 6.3 Submission cards

Display:

- Job title.
- Hiring company.
- Vendor.
- Recruiter.
- Rate.
- Submission date.
- Current stage.
- Next required action.
- Follow-up date.
- Relevant alerts.

Users must be able to open a submission directly from its card.

## 7. Global search and advanced field filtering

**Core platform requirement.** Search must be available throughout the application and must not be restricted to the job listing page.

### 7.1 Global search

Provide a persistent global search bar in the application header.

It must support searching across:

- Jobs.
- Job titles.
- Job descriptions.
- Hiring companies.
- Job reference IDs.
- Job URLs.
- Vendors.
- Recruiters.
- Recruiter email addresses.
- Recruiter phone numbers.
- Submissions.
- Submission notes.
- Submission statuses.

Search results must be grouped by entity type where appropriate.

### 7.2 Advanced field filters

Provide a collapsible advanced filtering panel.

| Category    | Filter fields                                 |
| ----------- | --------------------------------------------- |
| Job         | Title, company, reference ID, URL             |
| Job details | Location, work arrangement, employment type   |
| Vendor      | Vendor name, vendor relationship status       |
| Recruiter   | Recruiter name, email, phone                  |
| Submission  | Status, rate, rate type                       |
| RTR         | RTR status, expiry date                       |
| Dates       | Created date, submission date, follow-up date |
| Activity    | Last activity, activity type                  |
| Job source  | Source, posting platform                      |

### 7.3 Filter controls

Support the appropriate control for each field:

- Text search.
- Exact match.
- Contains.
- Does not contain.
- Single-select.
- Multi-select.
- Numeric minimum and maximum.
- Date range.
- Before and after.
- Empty and non-empty values.
- Boolean filters.

### 7.4 Combining filters

Users must be able to combine multiple filters.

Example:

Find all Data Engineer submissions where:

- Vendor = Vendor A or Vendor B.
- Status = Submitted or Interview.
- Rate is greater than $65/hour.
- RTR expiry is within the next 30 days.
- Follow-up date is overdue.

Support:

- AND conditions between filter groups.
- OR conditions within multi-select fields.
- Clear individual filters.
- Clear all filters.
- Display active filters as removable chips.
- Show matching result counts.
- Preserve filter selections while navigating between related views.

### 7.5 Saved filters and views

Allow users to:

- Save filter combinations.
- Name saved views.
- Edit saved views.
- Delete saved views.
- Set a default view.
- Reuse filters in different supported layouts.

Examples:

- Active Submissions.
- Interviews Scheduled.
- Pending RTR.
- Follow-ups Due.
- Expiring RTR.
- Rejected Submissions.
- Vendor A Submissions.

Saved views must respect user and tenant permissions.

### 7.6 Search behavior and performance

- Debounce keyword searches.
- Support pagination or efficient incremental loading.
- Provide clear empty states.
- Display loading and error states.
- Support sorting by relevant columns.
- Avoid searching unauthorized tenant data.
- Index commonly searched fields.
- Use server-side filtering for large datasets.
- Keep Kanban and table results consistent.

## 8. Job and submission list views

Provide a structured table view alongside the Kanban board.

### Required capabilities

- Configurable columns.
- Column visibility controls.
- Column resizing where supported.
- Sorting.
- Pagination.
- Multi-select.
- Bulk actions.
- Export supported records.
- Row-level actions.
- Direct access to job and submission details.
- Consistent advanced filters.

### Suggested default columns

| Column         | Purpose                    |
| -------------- | -------------------------- |
| Job title      | Opportunity identification |
| Company        | Hiring company             |
| Vendor         | Submission channel         |
| Recruiter      | Responsible contact        |
| Rate           | Proposed rate              |
| Status         | Current pipeline stage     |
| RTR            | RTR status                 |
| Submitted date | Submission tracking        |
| Follow-up      | Next action                |
| Last activity  | Recent interaction         |

Bulk actions must require appropriate confirmation and permission checks.

## 9. Job and submission detail pages

### Job detail page

Display:

- Complete job information.
- Job description.
- Skills and requirements.
- Source URL.
- Job reference ID.
- Job discovery date.
- Associated vendors.
- All vendor submissions.
- Overall opportunity activity.

### Submission detail page

Display:

- Associated job information.
- Vendor details.
- Recruiter details.
- Rate and rate type.
- RTR information.
- Current status.
- Interview information.
- Follow-up information.
- Submission-specific notes.
- Activity timeline.
- Audit information.

The job page must show all associated submissions without combining their individual histories.

## 10. Follow-ups, reminders, and notifications

Provide a centralized follow-up management system.

### Features

- Create follow-up reminders.
- Set follow-up dates.
- Record completed follow-ups.
- Reschedule follow-ups.
- Identify overdue actions.
- Display upcoming reminders.
- Highlight submissions without recent activity.
- Provide RTR expiry alerts.
- Support user-configurable notification preferences.

### Notification events

- Upcoming follow-up.
- Overdue follow-up.
- RTR approaching expiry.
- Interview approaching.
- Submission status change.
- New offer.
- Important submission updates.

Use appropriate time zones and store timestamps consistently.

## 11. Vendor analytics and reporting

### 11.1 Core metrics

| Metric                       | Calculation                                                      |
| ---------------------------- | ---------------------------------------------------------------- |
| Vendor submission count      | Count of distinct submission records                             |
| Vendor response rate         | Responded vendor-contact events / eligible vendor-contact events |
| Interview rate               | Submissions reaching interview / eligible submitted submissions  |
| Offer rate                   | Submissions reaching offer / eligible submitted submissions      |
| Hire rate                    | Hired submissions / eligible submitted submissions               |
| Average response time        | Average time between vendor contact and recorded response        |
| Submission-to-interview time | Average time between submission and first interview              |
| RTR expiry count             | Number of RTR agreements approaching expiry                      |

Define eligibility, observation windows, and denominators in the reporting specification.

### 11.2 Analytics functionality

- Date range filtering.
- Vendor filtering.
- Job filtering.
- Company filtering.
- Submission status filtering.
- Historical comparisons.
- Exportable reports.
- Vendor performance comparisons.
- Trend analysis.
- Missing-data indicators.

Do not treat unknown or missing outcomes as unsuccessful results.

## 12. Resume and job match intelligence

### 12.1 Resume management

Support:

- Resume uploads.
- Resume storage.
- Multiple resume versions.
- Resume selection for different opportunities.
- Resume version history.
- Resume deletion and replacement.

### 12.2 Job matching

Compare resume information with job requirements.

Identify:

- Matching skills.
- Missing skills.
- Relevant experience.
- Required qualifications.
- Preferred qualifications.
- Relevant certifications.
- Weakly supported requirements.

### 12.3 Explainability

Every match recommendation should include:

- Identified requirement.
- Matching resume evidence.
- Match explanation.
- Confidence or evidence strength.
- Suggested improvement, where appropriate.

### 12.4 AI restrictions

- Never invent qualifications.
- Never fabricate employment history.
- Never claim keyword similarity proves qualification.
- Never modify a resume without user approval.
- Clearly distinguish inferred matches from direct evidence.

## 13. AI-assisted productivity

Introduce AI capabilities incrementally after core workflows are reliable.

Potential capabilities:

- Job description summaries.
- Resume-to-job comparisons.
- Skill extraction.
- Duplicate job suggestions.
- Submission summaries.
- Recruiter interaction summaries.
- Follow-up message drafts.
- Vendor performance explanations.
- Natural-language search and filtering.

For example, users should eventually be able to ask:

"Show all active Data Engineer submissions through vendors with pending RTR and follow-ups due this week."

AI-generated results must be grounded in actual records, respect tenant permissions, and allow users to inspect the underlying records.

## 14. Privacy, security, and compliance

### Authentication and authorization

- Secure authentication.
- Role-based access controls where applicable.
- Tenant-level access restrictions.
- Server-side authorization.
- Session security.
- Protected integration credentials.

### Data security

- Encryption in transit.
- Encryption at rest.
- Secure file storage.
- Resume access restrictions.
- Protection of recruiter contact information.
- Audit logging.
- Appropriate backup and recovery processes.

### Privacy

- Do not send email content to analytics.
- Minimize external integration permissions.
- Provide a privacy policy.
- Support data export.
- Support account and data deletion.
- Define data retention policies.
- Keep external actions under user control.

## 15. Integrations

Plan integrations as modular capabilities.

| Integration       | Functionality                               |
| ----------------- | ------------------------------------------- |
| Email             | Associate relevant recruiter communications |
| Calendar          | Manage interviews and events                |
| Browser extension | Capture job postings                        |
| Job platforms     | Import supported job information            |
| Resume storage    | Secure document management                  |
| Notifications     | Deliver reminders and alerts                |

Integration permissions must be explicit, revocable, and appropriately scoped.

## 16. User experience and interface requirements

The application must provide a consistent, accessible, and efficient interface.

### Main navigation

Suggested navigation:

1. Dashboard
2. Jobs
3. Submissions
4. Kanban Pipeline
5. Vendors
6. Recruiters
7. Analytics
8. Resumes
9. Settings

### Dashboard

Display:

- Total jobs.
- Active submissions.
- Submissions by stage.
- Upcoming interviews.
- Pending RTR.
- Expiring RTR.
- Overdue follow-ups.
- Recent activities.
- Vendor performance overview.

### Interface requirements

- Consistent navigation.
- Responsive desktop and mobile layouts.
- Accessible forms.
- Clear empty states.
- Consistent error messages.
- Loading indicators.
- Confirmation for destructive actions.
- Clear distinction between job and submission records.
- Search and filters accessible from relevant pages.

## 17. Technical architecture and engineering requirements

The technical implementation must support reliable multi-tenant operation and future expansion.

### Architecture principles

- Separate job, vendor, recruiter, and submission domains.
- Maintain clear API contracts.
- Use database constraints for critical business rules.
- Use server-side validation.
- Keep integrations modular.
- Maintain reliable audit history.
- Design for pagination and growing datasets.
- Avoid unnecessary coupling between UI components and business logic.

### Data integrity

- Enforce valid foreign-key relationships.
- Prevent unauthorized cross-tenant associations.
- Enforce default job-vendor uniqueness for active submissions.
- Support explicit, auditable exceptional overrides.
- Preserve submission history.
- Handle concurrent submission creation safely.
- Use transactions for multi-record operations.
- Avoid destructive updates that erase historical information.

### Testing

Implement automated tests for:

- Job creation.
- URL extraction review.
- Job duplicate detection.
- Vendor creation.
- Recruiter management.
- Submission creation.
- Duplicate submission prevention.
- Exceptional duplicate overrides.
- Independent submission histories.
- Kanban transitions.
- Global search.
- Combined filters.
- Saved views.
- Analytics calculations.
- Tenant isolation.
- Authorization.
- Date and time-zone behavior.

### Release requirements

- Successful builds.
- Type checking.
- Automated tests.
- Database migration validation.
- Security checks.
- Code review.
- No unapproved merges.
- Verified deployment.
- Rollback strategy.

## 18. Development roadmap

## Implementation sequence

1. **Phase 1 — Data integrity and foundation**
   - Core database relationships.
   - Tenant isolation.
   - Job and vendor management.
   - Duplicate detection.
   - Submission uniqueness.
   - Audit history.
2. **Phase 2 — Core product workflows**
   - Job capture.
   - Manual quick-add.
   - Recruiter management.
   - Vendor submissions.
   - Job and submission detail pages.
   - Kanban pipeline.
3. **Phase 3 — Search and productivity**
   - Global search.
   - Advanced field filters.
   - Combined filtering.
   - Saved views.
   - Configurable table views.
   - Bulk actions.
4. **Phase 4 — Tracking and analytics**
   - Follow-up management.
   - RTR expiry alerts.
   - Interview tracking.
   - Vendor analytics.
   - Reporting and exports.
5. **Phase 5 — Resume intelligence**
   - Resume uploads.
   - Resume versioning.
   - Job matching.
   - Evidence-based recommendations.
6. **Phase 6 — Automation and expansion**
   - AI-assisted search.
   - Email and calendar integrations.
   - Browser extension.
   - Application autofill.
   - Advanced AI productivity features.

## 19. Consolidated acceptance criteria

The product is ready for its initial commercial release when the following requirements are satisfied.

| ID    | Acceptance requirement                                           |
| ----- | ---------------------------------------------------------------- |
| AC-01 | One job supports multiple vendor submissions.                    |
| AC-02 | One vendor supports multiple job opportunities.                  |
| AC-03 | Each submission maintains independent information and history.   |
| AC-04 | Duplicate submissions are checked before saving.                 |
| AC-05 | Duplicate warnings display existing submission details.          |
| AC-06 | Users can update existing submissions.                           |
| AC-07 | Exceptional duplicates require an explicit reason.               |
| AC-08 | Job capture supports URL extraction and user confirmation.       |
| AC-09 | Manual job creation is supported.                                |
| AC-10 | Duplicate job detection uses normalized information.             |
| AC-11 | Vendor and recruiter management are available.                   |
| AC-12 | Kanban supports drag-and-drop and alternative controls.          |
| AC-13 | Submission cards display vendor, rate, and next action.          |
| AC-14 | Global search covers all relevant entities.                      |
| AC-15 | Individual field filters are available.                          |
| AC-16 | Multiple filters can be combined.                                |
| AC-17 | Saved filters and views work correctly.                          |
| AC-18 | Search and filters remain consistent across supported views.     |
| AC-19 | Job and submission detail pages display appropriate information. |
| AC-20 | Follow-ups and RTR expiry alerts work accurately.                |
| AC-21 | Analytics use documented calculations.                           |
| AC-22 | Missing outcomes are not classified as failures.                 |
| AC-23 | Resume matching provides supporting evidence.                    |
| AC-24 | AI does not fabricate user qualifications.                       |
| AC-25 | Tenant isolation and authorization are enforced.                 |
| AC-26 | Important actions are recorded in audit history.                 |
| AC-27 | Critical automated tests pass.                                   |
| AC-28 | CI and release checks pass before deployment.                    |

## 20. Product priorities and scope boundaries

| Priority | Scope                                          | Release expectation |
| -------- | ---------------------------------------------- | ------------------- |
| P0       | Security, data integrity, duplicate prevention | Mandatory           |
| P0       | Jobs, vendors, recruiters, submissions         | Mandatory           |
| P0       | Job capture and submission workflow            | Mandatory           |
| P1       | Kanban and global search                       | Core release        |
| P1       | Advanced filters and saved views               | Core release        |
| P1       | Detail pages and activity history              | Core release        |
| P2       | Follow-ups and RTR notifications               | Next enhancement    |
| P2       | Vendor analytics                               | Next enhancement    |
| P3       | Resume intelligence                            | Advanced release    |
| P3       | AI-assisted productivity                       | Advanced release    |
| P4       | Browser extension and autofill                 | Future release      |
| P4       | Expanded integrations                          | Future release      |

The roadmap is a sequencing recommendation, not permission to omit acceptance criteria from the product specification.

## Final product definition

COSIT is a vendor-centric job opportunity and submission management platform that centralizes job discovery, vendor relationships, recruiter contacts, independent submissions, recruitment pipeline tracking, search, analytics, and resume intelligence.

Its defining capability is the ability to track one job across multiple vendors without duplicating the underlying job opportunity or losing individual submission histories.

**Non-negotiable product rules:**

- Jobs and submissions are separate entities.
- Multiple vendors can independently submit the same job.
- Duplicate job-vendor submissions are prevented by default.
- All important submission events retain their history.
- Extracted job information requires user confirmation.
- Search and filters must work across the platform.
- Analytics must use transparent calculations.
- AI must be explainable and must not fabricate information.
- Tenant isolation and data security apply to every feature.

**Development objective:** Deliver a reliable, production-ready product with a strong data foundation and complete core workflows before expanding into advanced AI and automation.

## 21. Kept from the earlier draft

Version 1.0 does not mention these. They stay valid until the owner decides otherwise.

### 21.1 Two sides, job seekers first

| | Job seekers | Small staffing companies |
| --- | --- | --- |
| Where | `/app`, the personal workspace | `/w/<id>`, an organization's workspace |
| Manage | Applications, vendors, contacts, follow-ups, offers | Clients, candidates, submissions, placements, finance |
| Access | Only that person | Five roles |
| Shared | Accounts, contacts, companies, jobs, submissions, tasks, activity log | the same |

Neither side sees the other's records.

`COSIT_COMPANIES=on` opens the company side, which is hidden. Decided Dec 23, 2026.

### 21.2 Users

| User | Problem | What COSIT gives them |
| --- | --- | --- |
| Job seeker, first of all a US IT consultant working through staffing vendors | Loses track of which vendor submitted them where. Two vendors submitting to one client can cost them the job | One record per real job, many submissions, and a duplicate warning |
| Recruiter at a small staffing company | Candidates, checks and submissions are spread over spreadsheets and email | Candidates, checks, submissions, interviews, offers and placements in one workspace |
| Owner or admin of that company | Colleagues need access to some records, not all | Workspaces, invitations and five roles |
| Finance at that company | Hours, invoices, commissions and splits are worked out by hand | Records calculated and locked in the database |

### 21.3 Journeys that must keep working

1. **Track a submission.** Add a vendor, a contact and a job, then two submissions through different vendors.
   - The same vendor cannot be added twice to one job, except as section 5.3 allows.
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

### 21.4 Rules for every feature

- **Private:** no user or workspace can read or change another's records, even with a guessed id.
- **Honest:** the app never claims that an email was sent or a call was made unless it did it.
- **Accessible:** forms work by keyboard, errors are announced and shown at the field. Target: WCAG 2.2 AA (**Open**, not audited).
- **Usable on a phone:** no page scrolls sideways, except a board made to.
- **Works without extras:** Gmail, and later AI, can be off without breaking anything.

**Planned for later, without a date:** contact import on the personal pages, Outlook, WhatsApp Business, a mobile app.

**Not planned:** moving money, running payroll, tax advice, deciding work eligibility, unsolicited bulk messages.

### 21.5 Prices

Free during the beta. The landing page announces Pro at $9.99 and Premium at $19.99 per month as "coming soon".
Neither can be bought yet.

### 21.6 Open from the earlier draft

- **Success measures:** decided in version 1.1, see section 22.3.
- **Open: plans for organizations.** The announced prices describe a personal plan.
- **Open: competitor and market research.** None is recorded in this repository.
- **Open: default employment type** of a new job, now Contract (issue #6).
- Gmail stays on at launch as early access. Without Google's verification of the restricted `gmail.readonly` scope, Google shows a
  warning and allows 100 users over the lifetime of the Google project. Apply for verification before that.

## 22. Decisions of Jan 1, 2027 (version 1.1)

The owner made these decisions on Jan 1, 2027, after a review of requirements, plan, status and process. The order of work that follows from them
is in [ROADMAP.md](ROADMAP.md#before-the-first-invitations).

### 22.1 Who COSIT serves first

IT consultants first. The company side (section 21.1) stays switched off on live and is a test area for the owner until consultants use COSIT
every week.

### 22.2 When outside consultants are invited

After the fixes and the priority features below: the setup work (own domain and email service, regular backups, a privacy page that matches the
code, deleting one's own account), the open bugs, the documents and the release process, and the features of 22.4 and 22.5. This settles decision 1
of the roadmap for the first invitations.

### 22.3 Success measures

Counted every week once consultants are invited:

- consultants who record a submission in their first week;
- consultants still active in their fourth week;
- duplicate submissions caught.

### 22.4 Priority one: jobs from vendor emails

- A job is always linked to the vendor, and the recruiter, who sent it.
- A Gmail add-on with an **Add job to COSIT** button, working like adding a suggested contact. It reads only the open email and its thread, never
  the whole inbox. Nothing is saved before the person confirms (section 3.1), and the email text is not stored.
- A page that lists the job suggestions waiting for review. Suggestions come from the add-on first, and also from scanning the inbox once Google's
  yearly security assessment for the restricted Gmail scope is done.

### 22.5 Also before the first invitations

- "Was I already submitted?": type a client name or reference ID and see who submitted you there, when and at what rate.
- Reminders outside the app for follow-ups and RTR expiry (section 10).
- A calendar view inside COSIT with interviews, follow-ups, RTR expiry dates and vendor check-ins, and an "Add to Google Calendar" link on each
  interview. Syncing with Google Calendar comes later.
- Vendor relationships, because a vendor calls the consultants they know first, and staying in touch after a rejection brings the next
  requirement:
  - one timeline per vendor with every call, email and submission across its recruiters;
  - a check-in rhythm per vendor, in place of one 14-day rule for everyone;
  - a suggestion to stay in touch after each rejected or withdrawn submission. The person writes and sends the message.
- The job search (`COSIT_JOB_SEARCH`) is switched on before the invitations, once the privacy page describes it.
- An account without a sign-in for 18 months is deleted with its records. Two warning emails with an export link come first, and one
  sign-in keeps the account. The privacy page says so.

### 22.6 After the first invitations

Availability notes to chosen vendors, sent one at a time by the person; relationship health per vendor (last contact, reply times, submissions that
became interviews and offers, how each ended); notes per recruiter; a search box and sorting in each column header of the lists of jobs,
contacts and suggestions. The relationship health replaces the vendor analytics of section 11 as the next step there.

### 22.7 Open

Where the resume sent with each submission is kept: in COSIT's database now with Google Drive later, or a Drive version that keeps the exact file
sent. The owner is deciding.
