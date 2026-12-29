# Runbook

What to do when COSIT is broken. For a possible leak or lost data, use `/incident-response` as well. Looking changes nothing; every change to
the live site needs the owner's yes.

## How you find out

- Every hour, `.github/workflows/monitor.yml` opens `https://cosit-alpha-sandy.vercel.app/api/health`. When it fails four times in a row, the run
  fails and GitHub emails the person who last changed its schedule. Failed runs must be turned on in GitHub under Settings → Notifications → Actions.
- `{"ok":true}` means: the app answers, the database answers, and there were fewer than 10 errors in the last two hours.
- Someone sends you the reference from an error message.

It does not notice: errors in the browser, a wrong result without an error, emails that never arrive, and probably errors in `src/proxy.ts` that
affect only some addresses. Refusals count as errors too: one person whose Gmail access expired and who tries ten times causes an alarm.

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

## Replace a key

| Key | Where | Effect |
| --- | --- | --- |
| Supabase public key | Supabase → Project Settings → API Keys, then `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel, then redeploy | It is public by design. Replace it only when Supabase advises it |
| Supabase secret keys | Supabase → Project Settings → API Keys | COSIT uses none. Replace a leaked one at once: it skips every access rule |
| `GOOGLE_CLIENT_SECRET` | Google Cloud → the OAuth client, then Vercel, then redeploy | Connected people stay connected |
| `GMAIL_TOKEN_KEY` | A new value in Vercel (`openssl rand -base64 32`), then redeploy | Everyone must disconnect and connect Gmail again |

Put keys directly into the dashboards, never into a chat, a ticket or the repository.

## Release a change to monitoring

The database first, then the app: without `health()` in the database, the check reports trouble. For the first release, run
`supabase/release/monitoring_trial.sql`, then `monitoring_apply.sql`, compare with `supabase/tests/structure.sql`, and mark `20261226100000` as applied
([EDD.md](../architecture/EDD.md#deployment), step 4). On a database that has the job search migrations already, this one comes late: run the same script there.

`20261226200000_gmail_contact_reads.sql` must also be on the database before the app: without it, Gmail sync and the Profile page fail.

A new page, or a new place for `logError()`, needs a migration that replaces `record_error()` with longer lists. A unit test fails until then.
