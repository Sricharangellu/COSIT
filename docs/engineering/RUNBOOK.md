# Runbook

What to do when COSIT is broken. For a possible leak or lost data, use `/incident-response` as well. Looking changes nothing; every change to
the live site needs the owner's yes.

## How you find out

- Every hour, `.github/workflows/monitor.yml` opens `https://cosit-alpha-sandy.vercel.app/api/health`. When it fails four times in a row, the run
  fails and GitHub emails the person who last changed its schedule. Failed runs must be turned on in GitHub under Settings → Notifications → Actions.
- `{"ok":true}` means: the app answers, the database and the sign-in service answer, and there were fewer than 10 errors in the last two hours.
- Someone sends you the reference from an error message.

It does not notice: errors in the browser, a wrong result without an error, emails that never arrive, and probably errors in `src/proxy.ts` that
affect only some addresses. The sign-in service can answer the check and still refuse people; that is noticed once it caused 10 errors. Refusals count as errors too: one person whose Gmail access expired and who tries ten times causes an alarm.

GitHub may start the check late, and stops running it when the month's free minutes are used up. It needs about 720 of 2,000, and the tests use the rest. While the database is down, errors are only in Vercel's log, which the free plan keeps for about an hour.

## The check failed

1. Open the health address yourself. Is it fine again? Then look at the list of errors below and stop here.
2. **No answer, or Vercel's error page:** look at the newest deployment in Vercel, and at vercel-status.com. If trouble began with a deployment, go back a version.
3. **`{"ok":false}`:** look at the project in Supabase. Is it paused or unhealthy, or does status.supabase.com report trouble? A free project pauses
   after about a week without use; the dashboard has a button to start it again.
4. **The database is fine:** there were 10 errors or more. Look at the list.

Anyone can report invented errors with the site's public key. That can cause a false alarm, and above 200 errors an hour real ones are no longer stored. It
cannot reveal or change anything. Signs: about 200 rows within an hour, while the site works.

## Find an error

In the Supabase dashboard of the live project, SQL editor. These only read:

```sql
-- One reference from an error message
select * from public.app_errors where reference = '0a1b2c3d';

-- What went wrong in the last two days, most frequent first
select place, code, count(*) as errors, max(happened_at) as latest
from public.app_errors where happened_at > now() - interval '2 days'
group by place, code order by errors desc;
```

- `place` is a name from the code: search for `logError("<place>"`. Or it is a page by its pattern: `render /app/jobs/[id]`.
- `code`: five characters come from Postgres (`42501` no right, `57014` took too long), `PGRST…` from Supabase's data API, a word like `TypeError` from the code.
- `other` and `unknown` mean that `record_error()` does not know the name. Vercel's log has it.
- The same line with the same reference is in Vercel's log, for as long as Vercel keeps it. For errors that nothing handled, Next.js also logs the message
  and where it happened. A message can quote what someone typed, so read a piece of that log before you share it.
- Rows are deleted after 30 days, at the next error.

## Go back a version

On the project's overview page in Vercel, choose **Instant Rollback**. The free plan can go back only to the deployment just before. Afterwards, new versions no
longer go live by themselves, until you promote one: **Manage** on the same tile, choose the deployment, **Confirm**.

The older version runs with the settings it was built with. So after replacing a key, do not go back past that change: redeploy instead.

The database stays as it is, so first check on the release page in `docs/releases/` that this version works with the current database. A database change is not undone but repaired with a new one.

Then:

1. Open the site, log in and open a record. Is the problem gone?
2. If the older version has no `/api/health`, the hourly check now fails although the site works. Pause it: GitHub → Actions → Monitor → **⋯** →
   **Disable workflow**. Switch it on again with the repaired version.
3. Repair it on a `hotfix/` branch from `main` ([BRANCHING.md](../BRANCHING.md)). After the merge, **promote the new version by hand**, as described above.
   Until then the site stays on the old one.

GitHub's **Revert** button on the merged pull request is the slower way: it opens a pull request that must be merged and built. Use it to
take a change out of `main` for good, not to stop a problem quickly.

## The live site stays old after a merge

`scripts/vercel-ignore.sh` lets Vercel build the live site only after a merge commit from `test`, `hotfix/...` or a branch of the Revert button. A squash or
rebase merge is skipped: Vercel shows the deployment as **Canceled**, and nothing else tells you.

1. In Vercel, open **Deployments** and find the one for the newest commit on `main`. If it says **Error**, the build failed: read its log instead.
2. Check on GitHub that this commit is what should be live, and that its checks are green. A database change it needs must be on live already.
3. On that deployment choose **⋯** → **Redeploy**, untick **Use project's Ignore Build Step**, and confirm.
4. Open the site and check that the change is there. If you went back a version before, promote the new one as well.

If every merge is skipped, look at Vercel → Settings → Environment Variables: "Automatically expose System Environment Variables" must be on. The script also names
the GitHub account, so renaming the account needs a change there.

## Replace a key

| Key | Where | Effect |
| --- | --- | --- |
| Supabase public key | Supabase → Project Settings → API Keys, then `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel, then redeploy | It is public by design. Replace it only when Supabase advises it |
| Supabase secret keys | Supabase → Project Settings → API Keys | COSIT uses none. Replace a leaked one at once: it skips every access rule |
| `GOOGLE_CLIENT_SECRET` | Google Cloud → the OAuth client, then Vercel, then redeploy | Connected people stay connected |
| `GMAIL_TOKEN_KEY` | A new value in Vercel (`openssl rand -base64 32`), then redeploy | Everyone must disconnect and connect Gmail again |
| `AUTH_LIMIT_KEY` | [Limit sign-in tries](#limit-sign-in-tries), from step 2 | Counts start again |

Put keys directly into the dashboards, never into a chat, a ticket or the repository.

## Limit sign-in tries

COSIT can refuse too many tries to sign in, sign up, or reset or change a password. The numbers are in `auth_limits()` in
`20270102010000_auth_limits.sql`. **Off** until all steps are done. Each step on live needs the owner's yes.

1. [Back up and test the restore](#back-up-and-restore). Then apply `20270102000000_keep_sent_companies.sql` and `20270102010000_auth_limits.sql`, in this order, and
   [mark them as applied](../architecture/EDD.md#mark-a-migration-as-applied).
2. On your own computer: `node scripts/auth-limit-key.mjs`. It shows a new key once, and one SQL statement. The statement holds no secret.
3. Run the statement in Supabase → SQL Editor.
4. Save the key in Vercel as `AUTH_LIMIT_KEY`, as a sensitive value, and redeploy. The test version has its own database, so it gets its own key and statement.
5. Check it on the test version first: eleven sign-ins with a wrong password and an invented email. The eleventh must say "Too many tries". Then
   look at `app_errors`: no `auth_limit_not_set_up` and no `no_visitor_address`.

| You see in `app_errors` | It means |
| --- | --- |
| `auth_limit_not_set_up` | The key is in Vercel, the statement is not in this database. Nothing is limited |
| `42501` at "sign in" | Key and statement do not belong together. Nothing is limited |
| `no_visitor_address` | The server does not know where the try came from. Then only changing a password is limited, and the count for one account is still reported |
| `many_tries_for_one_account` | More than 100 tries for one account within an hour. Nobody is locked out. Look at the sign-in log in Supabase |

**Off in an emergency,** at once: `delete from public.auth_limit_key;`. Or remove `AUTH_LIMIT_KEY` in Vercel and redeploy. When counting itself fails,
people can still sign in, and the error is recorded.

## Delete an account on request

People delete their own account on Settings. Two kinds write to support instead: those who cannot log in, and those whom the button refuses because of a
company or a second sign-in step. Answer within 30 days, as the privacy page promises.

1. **Is it really them?** Answer to the address of the account, and go on only after a reply from there. The sender of an email can be forged. With a second
   sign-in step, the mailbox alone is not enough: follow "Getting back in" in [ACCOUNT_SECURITY.md](../architecture/ACCOUNT_SECURITY.md) first.
2. Find the id under Authentication → Users. Then check, in the SQL editor of live. It only reads:

   ```sql
   with me as (select '<the id>'::uuid as id)
   select (select count(*) from public.workspace_members m join public.workspaces w on w.id = m.workspace_id, me where m.user_id = me.id and w.type <> 'personal') as companies,
          (select count(*) from public.audit_logs a join public.workspaces w on w.id = a.workspace_id, me where a.actor_id = me.id and w.type <> 'personal') as log_entries,
          (select count(*) from public.placement_terms t, me where t.commission_to = me.id) + (select count(*) from public.work_entries e, me where e.commission_to = me.id) as commissions;
   ```
3. **Any number above 0: stop.** Deleting would empty who did what, or who is owed a commission, and no rule exists for that yet
   ([ACCOUNT_SECURITY.md](../architecture/ACCOUNT_SECURITY.md#6-delete-my-account)). Write to the person why, and decide with the owner.
4. All 0: the owner deletes the user under Authentication → Users. It cannot be undone. Their records go with it, but not
   invitations to their address. If it was confirmed, delete those too: `delete from public.invitations where email = lower('<the address>') and accepted_at is null;`
5. Google is not told this way. If Gmail was connected, tell the person to remove COSIT at myaccount.google.com/permissions.
6. Write to the person that it is done. Keep no list with names.

**After bringing back a backup,** accounts deleted since then are there again. If the old database can still be read, compare the ids in `auth.users` and delete
those that are missing there.

**Before the button goes live** try it on the test project with an invented account. That needs the owner's yes. Check there:

- The account, its records and its sessions are gone, and `auth.audit_log_entries` and `auth.flow_state` hold nothing that the privacy page does not mention.
- `select has_table_privilege('postgres', 'auth.users', 'update, delete')` is true, and so is reading `auth.sessions` and `auth.mfa_factors`.
- An account with many records and resumes goes within 20 seconds.
- "Require current password" is on in the sign-in settings, `NEXT_PUBLIC_SUPPORT_EMAIL` is set, and a tested backup exists.

Switch the button off in an emergency: `revoke execute on function public.delete_my_account() from authenticated;`. It then says that the account is not deleted.

## Back up and restore

Before every database change on live. The two scripts and Postgres 17 are in `~/Backups/cosit` on the owner's Mac, outside iCloud. They are not in
this repository.

1. **Back up:** the owner runs `~/Backups/cosit/take-backup.sh` and types the database password. It only reads from live.
2. **Test it:** `~/Backups/cosit/test-restore.sh` restores the newest backup into a throwaway database on the Mac, counts the records and deletes the
   copy. It must end with `RESTORE OK`.
3. **Try the database change** on that copy: `COSIT_TRY="/full/path/a_apply.sql" ~/Backups/cosit/test-restore.sh`.

**Not in the backup:** settings and keys in Supabase and Vercel, files in Supabase Storage (COSIT stores none), and anything saved after it. The
backup holds personal data and the encrypted Gmail tokens: never copy it into this repository, a chat or a shared folder.

**Bringing data back to live was never tried.** Restore into a new Supabase project first, compare, and decide with the owner.

## Release a change to monitoring

The database first, then the app: without `health()` in the database, the check reports trouble, and without
`20261226200000_gmail_contact_reads.sql`, Gmail sync and the Settings page fail. One pair of scripts holds both changes: run
`supabase/release/fixes_trial.sql`, which must end with "TRIAL OK, nothing saved", then `fixes_apply.sql`, and
[mark `20261226100000` and `20261226200000` as applied](../architecture/EDD.md#mark-a-migration-as-applied). On live since Dec 29, 2026. On a database that has the job search migrations already, this one comes late: run the same script there.

Contacts suggested from Gmail need `20261226300000_gmail_suggestions.sql` before their code: run `supabase/release/suggestions_trial.sql`, then
`suggestions_apply.sql`, and mark `20261226300000` as applied. Without it, "Suggested from Gmail" fails.

The date filter needs `20261226400000_page_filters.sql`: `filters_trial.sql`, `filters_apply.sql`, then mark `20261226400000` as applied. Do this
before the code goes live: without it, Contacts and "Suggested from Gmail" show the error page.

The submissions table, vendors and search need `20261227000000` to `20261230200000`, all in one pair: `submissions_trial.sql` and `submissions_apply.sql`, with
`submissions_check.sql` before and after. They are made by `scripts/release-sql.mjs`; never edit them. Steps: [release plan](../releases/draft-submissions-table.md).

A new page, or a new place for `logError()`, needs a migration that replaces `record_error()` with longer lists. A unit test fails until then.
