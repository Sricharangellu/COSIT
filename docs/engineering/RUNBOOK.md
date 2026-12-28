# Runbook

What to do when COSIT is broken. For a possible leak or lost data, use `/incident-response` as well. Looking changes nothing; every change to
the live site needs the owner's yes.

## How you find out

- Every hour, `.github/workflows/monitor.yml` opens `https://cosit-alpha-sandy.vercel.app/api/health`. When it fails four times in a row, the run
  fails and GitHub emails the person who last changed its schedule. Failed runs must be turned on in GitHub under Settings → Notifications → Actions.
- `{"ok":true}` means: the app answers, the database answers, and there were fewer than 10 errors in the last two hours.
- Someone sends you the reference from an error message.

It does not notice: errors in the browser, a wrong result without an error, emails that never arrive, or Gmail refusing one person.
GitHub may start the check late. While the database is down, errors are only in Vercel's log, which the free plan keeps for about an hour.

## The check failed

1. Open the health address yourself. Is it fine again? Then look at the list of errors below and stop here.
2. **No answer, or Vercel's error page:** look at the newest deployment in Vercel, and at vercel-status.com. If trouble began with a deployment, go back a version.
3. **`{"ok":false}`:** look at the project in Supabase. Is it paused or unhealthy, or does status.supabase.com report trouble? A free project pauses
   after about a week without use; the dashboard has a button to start it again.
4. **The database is fine:** there were 10 errors or more. Look at the list.

Anyone can report invented errors with the site's public key. That can cause a false alarm, and during a flood real errors may only be counted. It cannot
reveal or change anything. Signs: many different places at once, `other`, or a high `count`, while the site works.

## Find an error

In the Supabase dashboard of the live project, SQL editor. These only read:

```sql
-- One reference from an error message
select * from public.app_errors where reference = '0a1b2c3d';

-- What went wrong in the last two days, most frequent first
select place, code, sum(count) as errors, max(happened_at) as latest
from public.app_errors where happened_at > now() - interval '2 days'
group by place, code order by errors desc;
```

- `place` is a name from the code: search for `logError("<place>"`. Or it is a page by its pattern: `render /app/jobs/[id]`.
- `code`: five characters come from Postgres (`42501` no right, `57014` took too long), `PGRST…` from Supabase's data API, a word like `TypeError` from the code.
- The same line with the same reference is in Vercel's log, for as long as Vercel keeps it. No names, addresses or messages are stored in either.
- Rows are deleted after 30 days, at the next error. Above 200 rows an hour, only the `count` of the newest row goes up.

## Go back a version

In Vercel, open Deployments, choose the last one that worked, and "Promote to Production". The database stays as it is, so first check on the release page
in `docs/releases/` that this version works with the current database. A database change is not undone but repaired with a new one.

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
`supabase/release/monitoring_trial.sql`, then `monitoring_apply.sql`, and compare with `supabase/tests/structure.sql`.
