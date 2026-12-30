# Changelog

What changed for people who use or run COSIT. Add a line under "Unreleased" in the pull request that makes the change. On release,
rename the heading to the date.

## Unreleased

**Added**
- Add a job from its link or its text. COSIT shows what it found and what not, and saves only what you leave in the form. A title is enough,
  and a new company can be typed right there. Before a job is saved or changed, COSIT names similar ones with the reasons, their status and their
  submissions. It never merges or blocks. Works with `COSIT_JOB_SEARCH` off, and needs the database of 20261230100000
- Vendors and recruiters: archive them and bring them back, with their submissions and history kept; a relationship ("Do not use" is a mark, never a
  block), email, phone and address for a vendor; a warning before a similar vendor or contact is saved, with the reason. A recruiter who changes company
  keeps the old submissions at the old vendor, and the page says where they worked before. "Delete" moved to the end of the edit form. The recruiter
  of a submission that was sent can only be archived. Needs the database of 20261230200000
- Workspaces with invitations and five roles (#10)
- Shared contacts, companies, tasks and activities, with import and merging (#11)
- Recruiting: candidates, checks, interviews, offers and placements (#12)
- Finance: rates, hours, invoices, payments, commissions, expenses and splits (#13)
- Warning before saving a contact with the same name and email (#8)
- Password reset by email. The link works in any browser
- Export all personal contacts to a CSV file that can be imported again
- A support address on the privacy page, the terms and the landing page
- A setting that hides the company side, so job seekers see only their job search (`COSIT_COMPANIES`)
- Search over everything on every personal page: jobs, submissions, vendors, companies, recruiters and contacts, also by phone number in any
  format, reference ID, link or note. Ctrl K or Cmd K goes to the field. Needs the migration `20261230200000`
- A shorter menu on a phone: the main pages stay in view, the others are in "Menu". "Skip to content" for the keyboard. "Vendors & companies"
  is now "Vendors" in the menu, and "Profile" is "Settings"
- Behind a setting, after the launch (`COSIT_JOB_SEARCH`): job stages before applying, a Today page that fits the work into your time, and a
  dashboard from discovery to offer with weekly trends. An interview still counts when the application was rejected later
- Behind the same setting: paste or import jobs (CSV), warnings about jobs you already have, skills and years read from the description, your
  confirmed skills and experience, and a score with a reason for every part. Fixed rules, no AI
- Behind the same setting: resumes with versions that never change, exact downloads, a comparison of two versions, and the version used for each
  application. The privacy page says what is stored
- Behind the same setting: the day an application was sent, where, and its confirmation; the history of a job; and a download of everything a
  person recorded, with the resume files, as one ZIP
- Warning before a job gets a second submission through the same vendor, with the existing one to open. A second one needs a reason, which
  stays in the history; after a rejected or withdrawn one it only warns. "Date sent" and "Follow up on" are now on every submission
- A page for each submission: details, alerts, next step, tasks, interviews, notes and its own timeline. Editing and removing moved there from
  the job. New on a submission: the first contact with the vendor, and the day a signed right to represent ends, with a warning a week before
- Submissions as one table at `/app/submissions`: filters that combine, chips to take each one out, sorting, columns, pages, saved views with one
  that opens first, a CSV file of everything that matches, and one change for several submissions. Jobs has the same filters, pages and file
- Vendors and recruiters have the same search, filters, sorting and pages, and the menu opens the tab of each. "Submission added." links to the new
  one, a vendor marked "Do not use" warns in the submission form, and a job shows its reference ID, pay and skills also with `COSIT_JOB_SEARCH` off
- The pipeline has ten columns, from new opportunity to withdrawn, with the filters, views and count of the table. "Move" works with mouse, touch
  and keyboard, on the board, in the table, on a submission and on a job; dragging is an extra. Important moves ask first, and each one says what
  it changed. A status chosen while the page is still loading is no longer lost
- On the dashboard every number opens the list it counts. New: submissions by status, pending and expiring RTRs, and upcoming interviews
- The owner gets an email when COSIT stops working, and can find an error by the reference a person sees. The list of errors holds no names,
  addresses or messages (`docs/engineering/RUNBOOK.md`)
- Change your password on Profile, with the current one, and sign out your other devices. "Log out" now ends only the device you use
- CI stops when `src/lib/types.ts` or the release scripts no longer match the migrations, and uses fixed versions of its test tools.
  Dependabot's security updates can reach `main` as hotfixes
- One pair of scripts for the next six database changes, a check that says whether they are on a database, and a plan for that release. CI tries them on
  invented records
- How to back up the live database and test the backup (`docs/engineering/RUNBOOK.md`)
- Product requirements version 1.0, and a roadmap that compares them with the code
- Engineering documents, commands, reviewers and guardrails for working with Claude Code
- `CLAUDE.md` as an operating manual: roles, task board, phases, ways of working together, and what counts as done
- A reviewed plan for account security: change password, sign out other devices, delete my account, optional second sign-in step
  (`docs/architecture/ACCOUNT_SECURITY.md`). Nothing of it is built yet
- An honest record of data, access, suppliers, risks and SOC 2 security points in `docs/compliance/`. It says what is live and what is not, and
  claims no certification
- One place for each kind of document, ten agent roles, and skills for planning, building, releasing and incidents
- Four controls that always apply, the path of a task as a diagram, and Trello as the task board

- A date filter on Contacts and Suggested from Gmail: shortcuts such as "This month", or a day, week, month, year or range from the calendar.
  Each page remembers its own. Suggested from Gmail starts with the last 30 days instead of always reading 90
  (`20261226400000_page_filters.sql` before the app)
- The history of a job also shows changes of rate, right to represent, vendor, recruiter, date sent, follow-up date and notes, submissions added as an
  exception or deleted, and who did it (`20261230000000_submission_integrity.sql` before the app;
  the date sent from `20261230100000_submission_workflow.sql` on). Behind `COSIT_JOB_SEARCH` until the
  submission page exists

**Fixed**
- The rates on the wider dashboard leave out applications that still wait for an answer, or ended without a known result, and say how many.
  Without any answer they say "Not enough data"
- In the submission form and the status lists, a rejection without a date is no longer given today's date as the day it was sent
- The privacy page says what COSIT reads and keeps, also from Gmail, which cookies it uses, and what stays until the account is deleted
- Deleting a company, a contact, a job or a submission no longer deletes calls, emails and notes that also belong to another one of them. The question before
  deleting says what is deleted and what stays
- Editing a submission or a job keeps its vendor or end client after the type of that company was changed
- The dashboard shows counts instead of two percentages that were wrong once an interview ended in a rejection
- Searching contacts finds text with `_`, commas, parentheses, quotes and `%`
- The job list shows the status of the submission that got furthest, a rate of only "$" is refused instead of saved as 0, and the dashboard no
  longer says you spoke to every recruiter when you have no contacts
- COSIT asks before you save a second submission for the same job as sent. "Save anyway" still saves it
- The dashboard, company and contact pages no longer scroll sideways on a phone, and the lists of contacts and companies fit a tablet
- The dashboard and the pipeline load only what they show, and the dashboard counts more than 1,000 submissions
- Changing a status from an old open page no longer overwrites a status that was changed elsewhere meanwhile
- A date typed without its time is no longer dropped while COSIT says "Task added.": the form asks for the time and keeps what was typed
- After a refused save, the first field with a problem gets the focus and its message is read out. "Try again" on an error page loads the page again,
  and the keyboard stays at a delete button when it asks for confirmation
- Losing the connection while saving no longer replaces the page: the form and its text stay, with a message
- When sign-in is not working, COSIT says so instead of "Email or password is incorrect" or "link expired", keeps people logged in, and logs it.
  The hourly check notices it too. Logging out then still works on the device in use
- A sign-up link works only in the browser that signed up, so nobody can be logged in to someone else's account by a link
- Undoing a release with GitHub's Revert button now reaches the live site. Before, Vercel skipped that build
- Gmail sync also finds the last 90 days of emails with a contact you add by hand or give another email address. The first sync after this
  change looks back 90 days for all contacts, which brings back emails that were skipped before, and also logged emails you deleted
- When you delete a contact and save the same person again, the emails that stayed with the company belong to the contact again
- Gmail sync reads up to 200 emails at a time, stays below Google's limit per minute, and says when to press "Sync now" again for the rest.
  Before, a large mailbox made it fail, or it skipped emails
- Saving a suggested contact no longer confuses similar addresses or company names that contain `_` or `%`
- "Suggested from Gmail" now looks for recruiters: it reads the signature of emails from company addresses or about jobs, and fills in name, title,
  company and phone. What it does not find stays empty. Recruiters come first, people it is not sure about are marked, and programs, account
  messages and texts forwarded by Google Voice are left out. Recruiters who write through a mailing tool are no longer missing
- Saving a suggested person at gmail.com no longer saves gmail.com as the website of their company
- When the stored Gmail access can no longer be read, COSIT asks you to connect Gmail again instead of trying again later
- On a phone, the menu shows every page and marks the one you are on
- On a phone, tapping a field no longer makes the page zoom in, and tasks are easier to tick off
- Example text, finished tasks and empty tick boxes are easier to see
- A call logged on a job or company page can name the person, and shows them. COSIT then stops telling you to call someone you just called
- An old edit form can no longer undo that a submission was sent, and a vendor with sent submissions can no longer be deleted
- The team invitation form keeps what you typed when saving fails, a submission that was sent can no longer be deleted from an old open tab,
  and Gmail is no longer blamed when COSIT itself could not save the emails
- When saving or deleting fails, COSIT says so. When loading fails, it shows an error instead of an empty list. The same on the job search pages
- A failure while changing a status no longer replaces the submission date with today's
- Gmail actions stop after 10 seconds without an answer from Google
- The sign-up form keeps what was typed when something is wrong. Disconnecting Gmail says so when Google did not confirm it
- Dates follow the user's time zone, and the stage list updates at once (#8)
- Saving an open submission form no longer brings back a status that was changed outside the form
- Form errors appear at the field, and typed text is kept (#8)
- Plan and Gmail wording matches what the app does (#8)
- "Save anyway" works when another contact has the same email (#17)
- Enter on a dropdown no longer saves workspace forms (#19)
- Withdrawing a submission that was never sent no longer marks it as submitted

**Security**
- Scripts that are not COSIT's own cannot run in its pages
- Error logs no longer contain what people typed. Messages show a reference to give to support
- Wrong or missing production settings stop the build. Vercel previews show a "Test version" banner
- Claude Code connects to the live Supabase project read-only

**Database**
- Needs the changes in `supabase/release/apply.sql` before the code goes live
- Then `supabase/release/fixes_apply.sql`, also before its code goes live: `20261226100000_monitoring.sql`, and `20261226200000_gmail_contact_reads.sql`,
  up to when Gmail was read for each contact
- `20261226300000_gmail_suggestions.sql`, before its code goes live: the result of the last check for contacts in Gmail
- After that release: `20261227000000_job_search.sql`, tables for the personal job search. A submission that was sent can no longer be deleted

## Dec 22, 2026

- Suggested contacts from Gmail, saved with one click
- A clear message when the confirmation link opens in another browser

## Dec 21, 2026

- First version: accounts, companies, contacts, jobs, submissions, pipeline, tasks, activity log and dashboard
- Optional read-only Gmail connection
