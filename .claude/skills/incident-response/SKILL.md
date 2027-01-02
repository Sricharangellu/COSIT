---
name: incident-response
description: Handle a problem on the live COSIT site - outage, lost or wrong data, or a possible leak - from first facts to a written review.
argument-hint: <what is happening>
---
Incident: $ARGUMENTS

**Look, do not change.** Reading live state is fine. Every change to live (rollback, SQL, settings, keys) needs the owner's yes for that
step. Never print personal data, keys or tokens.

1. **Facts.** What fails, since when, for whom, and what changed shortly before (deployments, migrations, settings).
2. **Severity.** *Critical:* possible leak, lost data, or nobody can sign in. *High:* a main journey fails. *Normal:* there is a way around it.
3. **Stop the harm first**, with the step that is easiest to undo. Usually that is promoting the previous version in Vercel. Check first that
   it still works with the current database.
4. **Data at risk?** Keep the evidence: no deleting and no repairs until a backup exists. Restore into a separate database and compare.
5. **Possible leak?** Tell the owner at once. List what data and whose, and which keys to replace. Privacy law can set short deadlines,
   for example 72 hours under GDPR. Whether to report is for the owner and a lawyer.
6. **Cause.** Prove it with logs, code and a reproduction on a local copy, then fix it with `/bugfix`. The pull request
   from `hotfix/<name>` into `main` says `Mode: Incident` and `Record follows: <card or issue>`.
7. **Confirm** on the live site that the journey works again.
8. **Review.** Draft `docs/releases/incident-<date>.md`: timeline, effect, cause, fix, and what would have caught it earlier. No blame and no
   personal data.

Report after each step: what is known, what is not, and the decision needed now.

`docs/engineering/RUNBOOK.md` explains the hourly check, the list of errors, going back a version and replacing keys. Vercel's free plan keeps logs
only briefly. Save what matters early, without personal data.
