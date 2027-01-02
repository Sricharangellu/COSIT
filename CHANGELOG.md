# Changelog

What changed for people who use or run COSIT. Add a line under "Unreleased" in the pull request that makes the change. On release,
rename the heading to the date.

## Unreleased

**Added**
- One decision process for all work with three modes, independent agents and written records, and an assessment of the whole app
- Tasks on the dashboard and the page Tasks say which submission, job, contact or company they are about, with a link
- The dashboard counts overdue tasks too, beside the overdue follow-up dates of submissions
- Browser tabs show the name of the job, the contact or the company
- Delete your account yourself on Settings, with your password: at once, with everything in it, and for good. COSIT then asks Google to end its access to your
  Gmail. An account that is or was in a company's workspace is not deleted by the button; the page says whom to write to
- The privacy page says how to delete an account, what stays after that, and what a company keeps. It also names interviewers and your
  notes about interviews, and the time zone guessed from the internet address

**Fixed**
- "Suggested from Gmail" opens with what earlier checks found and reads Gmail only at your first visit after connecting it and when you press "Apply". The privacy page says so. Before, each visit read it again, and two within a minute failed
- A contact without a company whose title says recruiter is listed under Recruiters
- The history of a job names the stage a submission had, such as "RTR pending", instead of "New opportunity", from the changes it recorded. A deleted one that was not sent says "not sent"
- Settings says "No complete sync since you connected Gmail" instead of "never", because emails of saved suggestions can be logged already
- A suggested contact gets the company that a colleague at the same address signs with. Names that do not resemble the address are ignored, and different names leave it empty

**Database**
- One more change, `20270102020000_delete_my_account.sql`, after all others. It goes before the app or together with it, because the privacy page promises the button

## Dec 31, 2026: submissions table, vendors and search

**Added**
- A technology-independent enterprise engineering framework covering 15 disciplines, linked from the Claude and Codex instructions
- Suggested from Gmail: search and filter the current scan, track review progress, and restore skipped contacts without losing form edits
- Add a job from its link or its text. COSIT shows what it found and what not, and saves only what you leave in the form. A title is enough,
  and a new company can be typed right there. The link reader does not open LinkedIn, Indeed, Glassdoor, ZipRecruiter, Dice and Monster: paste the text
- Before a job is saved or changed, COSIT names similar ones with the reasons, their status and their submissions. It never merges or blocks
- Warning before a job gets a second submission through the same vendor, with the existing one to open. A second one needs a reason, which
  stays in the history. After a rejected or withdrawn one it only warns
- A page for each submission: details, alerts, next step, tasks, interviews, notes and its own timeline. Editing and removing moved there from
  the job. New on a submission: the first contact with the vendor, and the day a signed right to represent ends, with a warning a week before
- The timeline names changes of status, rate, right to represent, vendor, recruiter, date sent, follow-up date and notes, with the time and who did it.
  A deleted submission leaves a line on its job
- The pipeline has ten columns, from new opportunity to withdrawn. "Move" works with mouse, touch and keyboard, on the board, in the table, on a
  submission and on a job. A mouse can also drag. Important moves ask first, and each one says what it changed
- Submissions as one table at `/app/submissions`: filters that combine, chips to take each one out, sorting, columns, pages, a CSV file of everything
  that matches, and one change for several submissions. The pipeline has the same filters
- Saved views for submissions with the pipeline, jobs, vendors and contacts, with one that opens first from the menu. A link with a filter always
  opens what it says
- Jobs, vendors and recruiters have the same kind of filters, sorting and pages. Jobs can be downloaded as CSV,
  in the order of the page. "Sort by" and "Show" load with "Go". When all are archived, the list says so with a link to them
- A submission has the same status words on every personal page: "New opportunity" for Prospect, "Interview" for Interviewing, "Hired" for Accepted
- Search over everything on every personal page: jobs, submissions, vendors, companies, recruiters and contacts, also by phone number in any
  format, reference ID, link or note. Ctrl K or Cmd K goes to the field
- Archive vendors and contacts and bring them back, with their submissions and history kept. The recruiter of a submission that was sent can only
  be archived
- A vendor has a relationship, email, phone and address. "Do not use" warns in the submission form and never blocks
- A warning before a similar vendor or contact is saved, with the reason
- A recruiter who changes company keeps the old submissions at the old vendor, and the page says where they worked before
- On the dashboard every number opens the list it counts. New: submissions by status, pending and expiring RTRs, and upcoming interviews
- A shorter menu on a phone: the main pages stay in view, the others are in "Menu". "Skip to content" for the keyboard. "Vendors & companies"
  is now "Vendors" in the menu, and "Profile" is "Settings", there and on the pages
- A job shows its reference ID, pay, skills, the day it was added and its history, with who and when, also with `COSIT_JOB_SEARCH` off.
  The history has the main steps of each submission, with a link to it. The details stay on the page of the submission

**Fixed**
- An edit form that was open for a while no longer overwrites what was saved elsewhere since then. COSIT names the fields, shows the newer text and keeps
  what you typed. Changes to different fields both stay. For companies, contacts, job details and requirements
- A company that is the client of a submission that was sent can no longer be deleted, only archived, like its vendor. The page says why
- "Read the description again" on a job (`COSIT_JOB_SEARCH`) no longer replaces the saved skills and years at once. It fills the form, shows what each field held
  before, and can be undone. Only "Save requirements" saves. A field for which nothing was found stays as it is
- Clearer keyboard focus, more visible field boundaries, larger standard controls on phones, and more room for content on small screens
- Bulk submission updates skip records that changed concurrently instead of overwriting a newer edit
- The rates on the wider dashboard (`COSIT_JOB_SEARCH`) leave out applications that still wait for an answer, or ended without a known result, and say
  how many. Without any answer they say "Not enough data"
- A rejection without a date is no longer given today's date as the day it was sent
- A status chosen while the page is still loading is no longer lost

**Database**
- Two more changes, after the six below: `20270102000000_keep_sent_companies.sql` and `20270102010000_auth_limits.sql`. The app works with and without them.
  Release the app first or together with them
- Sign-in limits: COSIT can refuse too many tries to sign in, sign up, or reset or change a password. **Off** until the owner switches them on with the new
  setting `AUTH_LIMIT_KEY` and one statement in the database (`docs/engineering/RUNBOOK.md`)
- Six changes, **before** the app, in one step with `supabase/release/submissions_apply.sql`: `20261227000000_job_search.sql`,
  `20261228000000_job_intake.sql`, `20261229000000_resume_files.sql`, `20261230000000_submission_integrity.sql`,
  `20261230100000_submission_workflow.sql` and `20261230200000_search_and_views.sql`. The app fails without them. Plan:
  `docs/releases/draft-submissions-table.md`
- A submission that was sent can no longer be deleted, nor its job. Its job can never be changed
- One **active** submission per job and vendor, instead of one ever
- A trial script and a check for these changes. CI tries them on invented records
- No new settings

## Dec 29, 2026: monitoring, Gmail suggestions and fixes

[Release page](docs/releases/2026-12-29-monitoring-gmail.md)

**Added**
- The owner gets an email when COSIT stops working, and can find an error by the reference a person sees. The list of errors holds no names,
  addresses or messages (`docs/engineering/RUNBOOK.md`)
- Change your password on Profile, with the current one, and sign out your other devices. "Log out" now ends only the device you use
- A date filter on Contacts and Suggested from Gmail: shortcuts such as "This month", or a day, week, month, year or range from the calendar.
  Each page remembers its own. Suggested from Gmail starts with the last 30 days instead of always reading 90
- CI stops when `src/lib/types.ts` or the release scripts no longer match the migrations, and uses fixed versions of its test tools.
  Dependabot's security updates can reach `main` as hotfixes
- How to back up the live database and test the backup (`docs/engineering/RUNBOOK.md`)
- Product requirements version 1.0, and a roadmap that compares them with the code
- A reviewed plan for account security: change password, sign out other devices, delete my account, optional second sign-in step
  (`docs/architecture/ACCOUNT_SECURITY.md`). The first two are built
- An honest record of data, access, suppliers, risks and SOC 2 security points in `docs/compliance/`. It says what is live and what is not, and
  claims no certification

**Fixed**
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
- The sign-up form keeps what was typed when something is wrong. Disconnecting Gmail says so when Google did not confirm it

**Database**
- `supabase/release/fixes_apply.sql`: `20261226100000_monitoring.sql`, and `20261226200000_gmail_contact_reads.sql`, up to when Gmail was read for
  each contact
- `supabase/release/suggestions_apply.sql`: `20261226300000_gmail_suggestions.sql`, the result of the last check for contacts in Gmail
- `supabase/release/filters_apply.sql`: `20261226400000_page_filters.sql`, the date filter that each page remembers

## Dec 29, 2026: launch for job seekers

[Release page](docs/releases/2026-12-29-launch.md). The items behind a setting are in the code and switched off.

**Added**
- Workspaces with invitations and five roles (#10), behind `COSIT_COMPANIES`
- Shared contacts, companies, tasks and activities, with import and merging (#11), behind `COSIT_COMPANIES`
- Recruiting: candidates, checks, interviews, offers and placements (#12), behind `COSIT_COMPANIES`
- Finance: rates, hours, invoices, payments, commissions, expenses and splits (#13), behind `COSIT_COMPANIES`
- Warning before saving a contact with the same name and email (#8)
- Password reset by email. The link works in any browser
- Export all personal contacts to a CSV file that can be imported again
- A support address on the privacy page, the terms and the landing page
- A setting that hides the company side, so job seekers see only their job search (`COSIT_COMPANIES`)
- Behind a setting, after the launch (`COSIT_JOB_SEARCH`): job stages before applying, a Today page that fits the work into your time, and a
  dashboard from discovery to offer with weekly trends. An interview still counts when the application was rejected later
- Behind the same setting: paste or import jobs (CSV), warnings about jobs you already have, skills and years read from the description, your
  confirmed skills and experience, and a score with a reason for every part. Fixed rules, no AI
- Behind the same setting: resumes with versions that never change, exact downloads, a comparison of two versions, and the version used for each
  application. The privacy page says what is stored
- Behind the same setting: the day an application was sent, where, and its confirmation; the history of a job; and a download of everything a
  person recorded, with the resume files, as one ZIP
- Engineering documents, commands, reviewers and guardrails for working with Claude Code
- `CLAUDE.md` as an operating manual: roles, task board, phases, ways of working together, and what counts as done
- One place for each kind of document, ten agent roles, and skills for planning, building, releasing and incidents
- Four controls that always apply, the path of a task as a diagram, and Trello as the task board

**Fixed**
- When saving or deleting fails, COSIT says so. When loading fails, it shows an error instead of an empty list. The same on the job search pages
- A failure while changing a status no longer replaces the submission date with today's
- Gmail actions stop after 10 seconds without an answer from Google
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
- The changes in `supabase/release/apply.sql`: `20261222000000` to `20261226000000`

## Dec 22, 2026

- Suggested contacts from Gmail, saved with one click
- A clear message when the confirmation link opens in another browser

## Dec 21, 2026

- First version: accounts, companies, contacts, jobs, submissions, pipeline, tasks, activity log and dashboard
- Optional read-only Gmail connection
