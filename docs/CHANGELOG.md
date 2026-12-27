# Changelog

What changed for people who use or run COSIT. Add a line under "Unreleased" in the pull request that makes the change. On release,
rename the heading to the date.

## Unreleased

**Added**
- Workspaces with invitations and five roles (#10)
- Shared contacts, companies, tasks and activities, with import and merging (#11)
- Recruiting: candidates, checks, interviews, offers and placements (#12)
- Finance: rates, hours, invoices, payments, commissions, expenses and splits (#13)
- Warning before saving a contact with the same name and email (#8)
- Password reset by email. The link works in any browser
- A support address on the privacy page, the terms and the landing page
- A setting that hides the company side, so job seekers see only their job search (`COSIT_COMPANIES`)
- Engineering documents, commands, reviewers and guardrails for working with Claude Code

**Fixed**
- When saving or deleting fails, COSIT says so. When loading fails, it shows an error instead of an empty list
- A failure while changing a status no longer replaces the submission date with today's
- Gmail actions stop after 10 seconds without an answer from Google
- Dates follow the user's time zone, and the stage list updates at once (#8)
- Saving an open submission form no longer brings back a status that was changed outside the form
- Form errors appear at the field, and typed text is kept (#8)
- Plan and Gmail wording matches what the app does (#8)
- "Save anyway" works when another contact has the same email (#17)
- Enter on a dropdown no longer saves workspace forms (#19)

**Security**
- Scripts that are not COSIT's own cannot run in its pages
- Error logs no longer contain what people typed. Messages show a reference to give to support
- Wrong or missing production settings stop the build. Vercel previews show a "Test version" banner
- Claude Code connects to the live Supabase project read-only

**Database**
- Needs the changes in `supabase/release/apply.sql` before the code goes live

## Dec 22, 2026

- Suggested contacts from Gmail, saved with one click
- A clear message when the confirmation link opens in another browser

## Dec 21, 2026

- First version: accounts, companies, contacts, jobs, submissions, pipeline, tasks, activity log and dashboard
- Optional read-only Gmail connection
