# Account security

**A plan.** Of section 8, step 1 is built, and a smaller form of step 4: [the record of Jan 2, 2027](../engineering/decisions/2027-01-02-delete-my-account.md) says what differs from section 6. It covers an optional second sign-in step (authenticator app), changing a password, signing out everywhere,
deleting an account, and the privacy page. Sources were read on Dec 28, 2026. **[test]** marks what must be proven on hosted Supabase first.

Terms: a session has level `aal1` after the password and `aal2` after the second step. A *factor* is a person's authenticator app.

## What is there today

- People sign in with email and password only. "Google" in the code is the Gmail connection, not a sign-in.
- **"Log out" already signs out every device.** `src/app/auth/signout/route.ts` calls `signOut()`, whose default is
  [all sessions](https://supabase.com/docs/guides/auth/signout).
- COSIT uses neither Realtime nor Storage. Resume files are rows in `resume_files`, so the database rules below cover them.
- `config.jsonc` describes a local project. The live settings are in the dashboard and were not checked.

## 1. The database enforces it

One new function answers "may this session touch data?":

```
session_ok():  auth.sessions has a row with the token's session_id and the caller's id
          and  ( coalesce(the token says aal2, false)  or  the caller has no verified row in auth.mfa_factors )
```

It is `security definer`, `stable`, has `search_path = ''`, and is revoked from `public` and `anon`. It reads the level from the token, not
from the session row, so an old `aal1` token stays refused after its session moved up.
**It must never return null:** a token without `aal` would give null, and `if not null then raise` raises nothing. So the comparison has the
`coalesce`, and plpgsql functions write `if public.session_ok() is not true then raise`.

**Where it is checked.** All access passes through a few functions, so the check goes there and covers policies and functions alike.
The call graph was worked out from a database with all migrations applied:

| Gets the check | Which covers |
| --- | --- |
| `workspaces_with` | Policies of all CRM, recruiting and finance tables, and now `audit_logs`. `merge_contacts`, `finance_placements`, `close_placement`, and through `require_candidate`, `require_submission`, `require_finance` or the `lock_*` functions: `set_candidate_check`, `approve_candidate`, `set_submission_checks`, `create_placement`, `set_placement_terms`, `add_hours`, `add_fee`, `approve_entry`, `void_entry`, `create_invoice`, `void_invoice`, `record_payment`, `mark_commission`, `add_expense`, `void_expense`, `create_split`, `decide_split`, `create_allocation`, `decide_allocation` |
| `personal_workspace` | Policies of the job search tables, including `resume_files`. `add_resume_version`, `delete_resume_version` |
| `is_member` | Policies of `workspaces`, `workspace_members`. `workspace_team`, `remove_member` |
| `has_permission` | Policy of `invitations`. Through `require_permission`: `rename_workspace`, `invite_member`, `revoke_invitation`, `set_member_role`, `remove_member` |
| `create_workspace`, `accept_invitation`, `invitation_preview` | Themselves. They pass through none of the above |
| Restrictive policies on `profiles`, `gmail_connections` | The only personal tables whose policies ask for `auth.uid()` alone |

Left out on purpose: `record_error` and `health` (open to everyone, reveal nothing); `take_auth_try` (runs before sign-in, and refuses every caller
without the server's proof); `roles`, `permissions`, `role_permissions` (the same
text for everyone); `app_errors` (nobody can read it). The other `security definer` functions are trigger functions or internal ones that
signed-in people cannot call. `handle_new_user` can be called by name, but Postgres runs a trigger function only from a trigger.

**Why not a restrictive policy on every table,** as [Supabase's example](https://supabase.com/docs/guides/auth/auth-mfa) does? Functions
bypass policies, so the functions need the check anyway. Tried locally: with the policy alone, `contacts` gave 0 rows but
`workspaces_with` still answered. A second check on the other 34 tables adds nothing, and a loop over tables would miss those of later migrations.

**Cost.** Reading 20,000 contacts took 4.0 ms without a check, 4.4 ms with `(select public.session_ok())`, which runs once per query, and
198 ms with a bare call, which runs per row. Always write it with `select`. `audit_logs` calls `has_permission` per row: 20,000 rows went from
127 to 1,482 ms. Its policy therefore becomes `workspace_id in (select public.workspaces_with('audit.read'))`: 3.5 ms, faster than today.

**A session without the second step** can read and change no records. At Supabase Auth it can enter a code, sign out and change the name in
its sign-up details. It cannot change the password or email, add a factor or remove one
([user.go](https://github.com/supabase/auth/blob/master/internal/api/user.go),
[mfa.go](https://github.com/supabase/auth/blob/master/internal/api/mfa.go)), so **switching the step off needs the step** **[test]**.

**Known gap at Supabase** ([#2861](https://github.com/supabase/auth/pull/2861), open): those rules look at the session's row, not at the token. A
stolen `aal1` token of a session that later passed the step can therefore remove the factor, add one, and change the password or email (the
settings in section 4 still apply). Once the factor is gone, `session_ok()` accepts that token too, and all data is open until it expires.
So shorten the token lifetime from 60 to 15 minutes before step 5. Renewals and password sign-ins, failed ones too, share one limit per
address (150 per 5 minutes by default), and a refused renewal signs the person out. So raise that limit in the dashboard first, then shorten
the token lifetime, and test a refused renewal **[test]**.

## 2. Where the app asks

A page `/second-step` in `src/app/(auth)/`, outside `/app`, whose layout calls `requireUser()`. It calls `getUser()` itself:
no session → `/login`; no verified factor, or already `aal2` → `next` or `/app`; otherwise it asks for the code.

| Place | Change |
| --- | --- |
| `requireUser()` | After `getUser()`: a verified factor in `user.factors` and a session at `aal1` → `/second-step`. No extra call for people without a factor. `requireWorkspace()` and the Gmail and export routes use it already |
| `signIn` | With a verified factor, go to `/second-step` with `next`, so an invitation link survives |
| `src/proxy.ts` | Add `/second-step` to `SIGNED_IN`, **and exempt it from the `COSIT_COMPANIES` rule**. That rule sends every page outside `/app` to `/app`, which would be an endless loop at launch |
| `/auth/confirm` | None. It opens an `aal1` session and `/app` asks |
| `/auth/signout` | None. It must keep working at `aal1` |
| Google sign-in | Does not exist. If added, it also starts at `aal1` and `requireUser()` asks |

**Password reset does not get around the step.** The link opens an `aal1` session, and Supabase refuses a new password with
`insufficient_aal` when a factor exists. Today that shows "We couldn't change your password". The reset form must then ask for the code,
verify it with the link's session, and set the password. An email account alone is not enough, which is the point.

**One person can block the code page for everyone.** Supabase allows 15 code checks a minute per address, and that limit is
[not customizable](https://supabase.com/docs/guides/auth/rate-limits). COSIT calls Supabase from its server, so everyone shares its addresses.

| Option | Verdict |
| --- | --- |
| **The browser sends the code itself, on `/second-step` only** | **Recommended**, decided before step 5. That page alone gets the Supabase address in `connect-src` (`src/lib/content-security.ts`); everyone then has a limit of their own. Uses `createBrowserClient` from the installed `@supabase/ssr` **[test]** |
| Accept it | Free, but one free account with a script can keep everyone with the step out, and no setting helps |
| [Forward the visitor's address](https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding) | No. Needs a secret key in the app |

**The policy belongs to the loaded document,** so `/second-step` must be entered and left with a full page load. If it was reached by in-app
navigation, as after the login form, it reloads itself once before showing the form; after a correct code it uses
`window.location.assign(next)`. The browser client gets `autoRefreshToken: false` and `detectSessionInUrl: false`. The browser test signs in
through the form, not by opening the address.

Codes on the reset and Profile pages stay on the server; blocking those delays a change but locks nobody out. Changing a password has the
same weakness from step 1 on (30 per 5 minutes), but that limit can be raised in the dashboard. Show "Too many tries. Wait a few minutes."

## 3. Getting back in after losing the phone

Supabase Auth has recovery codes in its code, but **projects like ours cannot switch them on yet**
([#2979](https://github.com/supabase/auth/issues/2979), opened Dec 1, 2026; the installed `auth-js` 2.120.1 calls them "not yet publicly available").

| Option | Verdict |
| --- | --- |
| **Save the setup key** (the text form of the QR code) | **Recommended.** Typing it into any authenticator app brings the codes back. Whoever finds it still needs the password. It works more than once; switching off and on replaces it |
| A second device | Also offered: scan the same QR code twice |
| Our own recovery codes | No. More code to guard, soon replaced by Supabase's own |
| Reset by email, or text message | No. The mailbox would open everything; texts cost money and numbers can be taken over |

Switching on says that other devices will be signed out (Supabase does that), shows the key once, asks to confirm "I saved it", then asks for a code. **Last resort, by hand:** the person writes from the
account's address; the owner answers to that address, waits 7 days for an objection, then removes the factor in the Supabase dashboard
**[test]** and notes it. Without the mailbox there is no way back, and the page says so before switching on. Move to Supabase's recovery codes
once projects can use them.

## 4. Change password

A form on Profile: current password, new password. It calls `updateUser({ password, current_password })`
([docs](https://supabase.com/docs/guides/auth/password-security)). **The protection is the dashboard setting "Require current password"**,
because a thief with a session can call Supabase directly. Sessions opened by an emailed
link are exempt, so reset keeps working. That covers **every** emailed link, also a confirmation link with `token_hash`, which `/auth/confirm`
accepts. Check which links the live email templates send **[test]**.

- Other sessions end, this one stays
  ([user.go, UpdatePassword](https://github.com/supabase/auth/blob/master/internal/models/user.go)) **[test]**.
- Keep "Secure email change" on in the dashboard: a new address must then also be confirmed from the old one.
- **What a stolen open session can still do** if the step is off: read the data until signed out, and switch on the step with the thief's own
  phone. That locks the owner out, reset included. Our page asks for the password first, but Supabase itself does not. **It is probably
  possible today**, so step 1 turns adding authenticator apps off until step 5. Then switch on Supabase's emails for "password changed" and
  "factor added", and use the last resort of section 3.

## 5. Sign out everywhere

"Sign out other devices" on Profile calls `signOut({ scope: "others" })`. **"Log out" changes to `scope: "local"`**, or the two would mean the same.

Supabase deletes the sessions, so they cannot be renewed, but an access token
[stays valid until it expires](https://supabase.com/docs/guides/auth/signout), by default one hour. COSIT's pages refuse it at once, because
`getUser()` looks up the session. The gap is a stolen token sent directly to the database. `session_ok()` closes it: the row in
`auth.sessions` is gone, the check Supabase [suggests](https://supabase.com/docs/guides/auth/sessions). It costs one lookup by key per query.
Until step 3 the button must not promise an immediate end: "Other devices are signed out within an hour." If the dashboard's time or
inactivity limits for sessions are ever used, a row can outlive them, and `session_ok()` still accepts it until the token expires.

## 6. Delete my account

> **Built in a smaller form** (Jan 2, 2027, draft): `delete_my_account()` without `p_confirmed`. It refuses everyone who is or was in an organization, so none of the open
> rules below is touched, and it locks the workspace before the person, because the order below deadlocked in a run. What follows is the plan for organizations.

**In the app:** the person sees what will be deleted, types the password, and the code if the step is on. The server signs in with a
separate client that keeps no cookies (as in `password-reset.ts`), passes the step, and calls `delete_my_account()` with that new session.
It has read the Gmail token before; after success it asks Google to revoke it. If Google does not answer, the account is still gone and the
page says how to remove COSIT in the Google account. This order leaves nothing half done.

**`delete_my_account(p_confirmed uuid[])`** always means the caller (`auth.uid()`). `p_confirmed` holds the ids of the organizations that the
page named as "will be deleted" and the person confirmed. It can only stop a deletion, never widen it. In one transaction it:

1. requires `session_ok() is true` and a `password` entry in the token's `amr` list no older than 5 minutes. Renewing a token keeps the old time.
   A token stolen in those 5 minutes would pass; that is the remaining risk;
2. locks the caller's row in `auth.users`. No row: a simultaneous call was faster, answer "already deleted";
3. locks the caller's workspaces in order of id, as `require_permission` does;
4. refuses, with the names, if the caller is the only owner of a workspace that has other people, if the caller is alone in an organization
   that holds finance records, or if a commission in any
   workspace, also one they left, names the caller (see "Finance records" and "Commission" below);
5. refuses if the caller is now the only member of an organization that is not in `p_confirmed` (null counts as empty): "Your workspaces
   changed. Check the list again." This runs after the locks, so it sees what others just did;
6. writes `member.left` with email and role to the log of every workspace that stays, as `remove_member` does;
7. deletes the personal workspace and the confirmed organizations without finance records, and invitations sent to the caller's address;
8. deletes the row in `auth.users`.

A call after success finds no session and gets "sign in again". The app then goes to the login page, which says that the account is deleted.
An invitation accepted at the same moment can end in "deadlock detected" (`40P01`): one of the two is undone as a whole and shows "Please try
again". Locking invitations first is no cure: `revoke_invitation` locks the workspace first, and that pair then deadlocked in a local test.

**Finance records are never deleted with an account** (owner, Dec 28, 2026). An organization *holds finance records* when it has rates, hours,
invoices, payments, expenses or splits, voided ones included. Until the retention rules below are approved, such an account is not deleted by
the button: the page says why and gives the support address. The rules must settle, with a lawyer or accountant:

| Question | Starting point, not decided |
| --- | --- |
| How long, and from when | The legal period of the company's country and state, counted from the end of the accounting year |
| What is kept | Only what accounting needs: invoices with their lines, payments, expenses, and the names on them |
| What is deleted at once | Contacts, notes, candidates and resumes that no kept record needs |
| Who can read it meanwhile | Nobody in the app. The owner of COSIT, on a documented request |
| What happens at the end | Deleted, with a line in a log that holds no personal data |

**Commission: no rule yet** (owner, Dec 28, 2026). Nothing is forfeited, and `approve_entry` stays as it is. To be approved by the business and a lawyer:

| Kind | Proposed meaning | When the earner leaves or deletes the account |
| --- | --- | --- |
| Earned | The hours are approved, so the amount is fixed. Paid or not | **Unpaid: stays owed, always. Paid: stays on record.** Both with whom it belongs to |
| Pending | The hours are worked or entered, but not approved | Open |
| Future | Hours not worked yet, under rates that name the person | Open |

Today `commission_to` becomes empty when a user is deleted, **also when the owner deletes one in the Supabase dashboard**. The amount stays, but
not whom it is owed to. So check 4 refuses while the person is named in rates or in a commission, and nobody with one is deleted by hand.
Building the policy needs a way to keep the earner's name without the account.

**A request that cannot be carried out yet** is answered in writing with the reason. The lawyer decides what must be deleted meanwhile and by
when. Until then the privacy page must not promise full removal within 30 days, as it does today.

Tried locally with a trial version. **Without check 5, two owners who are the only members and delete at once both succeed, and the workspace
with its finance records is gone.** With it, the second is refused and can confirm the new list. With a third member, check 4 refuses the
second owner. A sent application, which nobody can delete alone, went with the personal workspace.
That trial still deleted lone organizations with finance records; the new check 4 has not been tried.

| What | Result |
| --- | --- |
| `profiles`, `gmail_connections`, `workspace_members` | Deleted with the user |
| Personal workspace: contacts, jobs, applications, resumes and files, history | Deleted by the trigger on `workspace_members` |
| Records in a shared workspace, finance included | **Stay.** `user_id`, `created_by`, `approved_by`, `checked_by`, `commission_to`, `invited_by`, `actor_id` become empty. Amounts stay. Nobody named in a commission can be deleted yet, see above |
| Contacts, tasks and candidates they looked after | Stay without that person |
| `audit_logs.details` | **Stays, and holds the person's email address.** Only people with `audit.read` see it. The retention period needs the legal check |
| Sessions, factors, identities | Deleted with the user **[test]**. An open access token finds nothing |
| Supabase's sign-in log | May keep the address for a time **[test]** |
| Backups | Keep the data until they are overwritten: [7 days on Pro, no automatic ones on Free](https://supabase.com/docs/guides/platform/backups), plus copies made by hand. Restoring one brings deleted accounts back, so the runbook must say: delete them again |

**Rights on hosted Supabase.** Checked on the live database by the team lead, reading only (Dec 28, 2026, Postgres 17.12): `postgres` has
`BYPASSRLS`, may read `auth.sessions` and `auth.mfa_factors`, and may read, update and delete in `auth.users`. That a function really deletes an
account there still has to be tried on the test project **[test]**. If it fails, deletion stays a request by email, as today.

## 7. Migration `20261226200000_account.sql`

One transaction with `lock_timeout = '5s'`: a stop if `auth.mfa_factors` has a verified row; `session_ok()`; the seven functions of section 1
with the check added; the policy of `audit_logs` and two restrictive policies; the rights; `record_error()` with the new places and pages.

**`delete_my_account()` gets a migration of its own in step 4**, with its tests, or it could be called before its open rules are settled.

- **Number.** It sorts before the three job search migrations. That is safe: they replace none of these functions, and their tables ask
  `personal_workspace`. If any of them is live first, give this one a later number.
- **The running version keeps working:** live tokens carry a `session_id`, and nobody has a factor (0 rows on live, Dec 28). That can change until
  step 1 is done, because [authenticator apps are on by default](https://supabase.com/docs/guides/auth/auth-mfa/totp). Hence the stop. Three
  policies lock their tables for a moment.
- **Trial.** If `session_ok()` were wrong, everyone would see empty lists. The trial script takes a real row from `auth.sessions` and stops if
  there is none. It sets `request.jwt.claims` with that row's `sub`, `session_id` and `aal`, runs `set local role authenticated`, and counts the
  rows of the main tables. After the change it does the same again, requires `session_ok()` to be true and the counts to be equal, and rolls back.
  It cannot prove what a real token contains, nor the case with a factor. So open COSIT right after applying, with the way-back script ready.
- **Way back:** a script that restores the functions and policies. No data changes. Run it **before** going back to an app
  version without `/second-step`, or people with the step see empty pages. A deleted account returns only from a backup.
- **Test stub:** `stub_auth.sql` needs `auth.sessions`, `auth.mfa_factors`, `auth.jwt()` and a session per test user. Existing suites then pass unchanged.

`supabase/tests/account_test.sql` must prove:

| Case | Proof |
| --- | --- |
| Step on, `aal1` | Every table except the three role tables gives 0 rows or refuses. Every function in section 1 refuses. `aal2` works |
| Step off, or factor unverified | `aal1` works as before |
| Session ended, or belongs to someone else | Refused, also at `aal2` |
| A future table or function | A test reads the catalog and fails if a policy, or a function people can call, reaches none of the checked functions and is not on the short list of exceptions |
| Token without `aal`, without `session_id`, or without `amr` | `session_ok()` is false, not null, when a factor exists. `create_workspace`, `accept_invitation` and the deletion refuse |
| `anon` | Can run neither new function |
| Another person | Their account, records and workspaces are unchanged after a deletion |
| Deletion | Refused without a recent password, after a reset link only, without the second step, and as last owner with others. Shared finance records stay, `member.left` is in the log. Refused when alone in an organization with finance records, and when named in rates or a commission: nothing changes then |
| Repeated and simultaneous | Two calls by one person; two owners at once, with and without a third member: the workspace and its finance records stay; an invitation accepted during deletion. These need two connections. Without a race: a colleague leaves after the page was loaded, and the unconfirmed organization stays |

## 8. Build order

Each step can ship alone.

| | Step | Files | Effort |
| --- | --- | --- | --- |
| 1 | Change password, sign out other devices, "Log out" for this device only. **No migration** | `settings/`, a new `account-actions.ts`, `auth/signout/route.ts`, `validation.ts`, browser test. Log places `password update` and `sign out other sessions` exist already | Small |
| 2 | Try the **[test]** items, the deletion function first, on a separate test project | none | Small |
| 3 | Migration, stub, tests, trial, apply and way-back scripts. Sign-out now works at once in the database | `supabase/`, `scripts/test-db.sh`, `tests/e2e/fake-supabase.mjs`, `DATABASE_SCHEMA.md` | Medium |
| 4 | Delete my account, with its own migration and the new privacy text | `supabase/`, `settings/`, `account-actions.ts`, `gmail.ts`, `privacy/page.tsx`, `RUNBOOK.md` | Medium |
| 5 | Second step: `/second-step`, switch on and off, reset form, proxy. Dashboard: token lifetime first; authenticator apps and emails on once the page is live | `(auth)/`, `auth.ts`, `proxy.ts`, `content-security.ts`, `password-reset.ts`, `settings/`, browser test | Large |

**Step 1 is safe alone on three conditions:** adding authenticator apps is off in the dashboard and `auth.mfa_factors` has no verified row (check
again on the day); the reset link is tried again after "Require current password" is switched on; and "Sign out other devices" promises no
immediate end.

**Ship 1 now, 3 when approved, 4 only after the open rules, 5 last.** Step 5 needs the email service, or nobody gets the warning emails.

**The privacy page** must say, once each part is live: you can delete your account yourself on Profile, at once, except while finance records or a commission must be kept; what stays in a company's
workspace, including your email address in its log; how long backups keep the data; that we store the sign-in secret of your authenticator
app if you switch it on; that Gmail access is revoked at Google. Replace "we will remove it within 30 days" but keep the address for people who cannot sign in.

## Decisions of the owner (Dec 28, 2026)

1. **Phone, saved key and mailbox all lost:** the account stays closed. Section 3 is the recovery policy: the saved key first, then a request
   from the account's own address with 7 days to object. No other way in.
2. **Alone in a company workspace:** its invoices are **not** deleted with the account. Records the law requires are kept, personal data follows
   the retention rules in section 6.
3. **Email address of someone who left:** stays in the company's log, subject to legal retention requirements, access controls and a retention period.
4. **"Log out" ends only this device.** A separate button ends the others.
5. **Built in parts.** Step 1 is approved. Every later step needs its own yes.
6. **Commission:** no forfeiture. The three kinds are defined in section 6 and need business and legal approval before anything is built.

**Still open, before the rest of step 4:** the retention rules, the period for the log, and the commission policy. On Jan 2, 2027 the owner let deletion go ahead for personal
accounts only, because none of these rules touch them.
