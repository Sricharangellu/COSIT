# Risks and incidents

Likelihood and effect are the writer's estimate, not a measurement. Owner must confirm them. "Live", "Draft", "Switched off" and "Planned"
are explained in the [README](README.md).

## Risks

| Risk | Likelihood | Effect | In place | Missing |
| --- | --- | --- | --- | --- |
| **Data is lost for good**: a wrong change, a deleted project, a fault at the supplier | Medium | High | Each database change is [one transaction](../../supabase/release/apply.sql), with a [trial](../../supabase/release/trial.sql) first | Regular backups and a second copy. Two backups by hand exist since Dec 29, 2026, and the first was [restored](../engineering/RUNBOOK.md#back-up-and-restore). The owner decided on Dec 27, 2026 to launch without one, while live held only their own account. **Live now has [three accounts](../product/PROJECT_STATUS.md).** Owner must confirm whose they are. |
| **An owner account is taken over** | Low to medium | High: all data | Keys are outside the repository | Proof of two-step sign-in, a list of accounts, a regular review |
| **One user sees another's data** | Low | High | Live: [row-level security](../../supabase/migrations/20261221000000_init.sql) and [tests](../../supabase/tests/rls_test.sql) on every pull request | An outside security test |
| **Gmail tokens are stolen** | Low | High: the permission allows reading whole mailboxes | Live: encrypted, key kept apart, read-only permission ([gmail.ts](../../src/lib/gmail.ts)) | A schedule for replacing the key |
| **COSIT reads or keeps more of a mailbox than people expect** | Medium | High | Live: at most 60 emails opened per check, no text stored, own rows only, and the privacy page says so. [Details](DATA.md#gmail) | A lawyer's review, Google's review, and deletion after 90 days that does not wait for a sync |
| **A user's password is guessed or reused** | Medium | Medium | Supabase Auth and its limits | Two-step sign-in for users, limits of our own |
| **Someone whose details are stored objects**: a contact or a person found in a user's Gmail | Medium | Medium | Users can delete contacts; in the draft, the recruiter of a sent submission only when the account goes. Disconnecting Gmail deletes the suggestions | A way to answer, and legal advice |
| **The privacy page promises something else than COSIT does** | Low. The draft has the new text in the same code | Medium | [DATA.md](DATA.md#the-privacy-page) lists what the draft adds to the page | A lawyer's review |
| **The link reader is used to reach inside networks, or against a site's wishes** | Low | Medium | Draft: addresses, names and redirects are checked, robots.txt is obeyed, some sites are never opened, and each person has a limit ([EDD.md](../architecture/EDD.md#reading-a-job-link)) | A review of the terms of job sites by a lawyer |
| **An account is not deleted in time** | Medium | Medium | The database removes personal records with the account, [tested locally](DATA.md#how-long-and-how-it-is-deleted). In the draft people delete it themselves, and there are [written steps](../engineering/RUNBOOK.md#delete-an-account-on-request) for the rest | A try on the test project, a record of requests |
| **Personal data in logs** | Low | Medium | Live: only place, code and reference ([log.ts](../../src/lib/log.ts)) | Next.js can still log a message for errors nobody handled |
| **COSIT is down and nobody notices** | Low | Medium | Live: [hourly check](../../.github/workflows/monitor.yml) that makes GitHub email the owner | A second person who gets the email. On the free plan, an unused database also pauses |
| **A bad change reaches live** | Medium | High | Live: [CI](../../.github/workflows/ci.yml) and [branch rules](../BRANCHING.md) | A lock on `main`, a second person |
| **A package or tool brings in harmful code** | Low to medium | High | Live: lock file, `npm audit`, [Dependabot](../../.github/dependabot.yml) | A review of new packages by someone else |
| **An AI tool reads or changes too much** | Medium | High | The connection in [.mcp.json](../../.mcp.json) is read-only, [settings](../../.claude/settings.json) ask before known commands that change the database, and a [hook](../../.claude/hooks/guard-files.mjs) protects secrets and old migrations from the edit tools only | A technical block on changes through the command line. A connection that cannot see real records |
| **The owner is unavailable** | Medium | High | The [runbook](../engineering/RUNBOOK.md) | A deputy with emergency access |

**First to fix:** regular backups before more people use COSIT and two-step sign-in everywhere.

## Incidents

For any incident follow [/incident-response](../../.claude/skills/incident-response/SKILL.md). The [runbook](../engineering/RUNBOOK.md)
adds the steps for an outage, errors, going back a version and replacing keys. They do not cover these points:

1. **Write down when you learned of it.** Legal deadlines can start then. Ask a lawyer at once which apply and who must be told.
2. **Decide whose data it is.** Contacts, candidates and people found in a user's Gmail count too. COSIT may
   have no other link to them than the user.
3. **Gmail tokens and their key both leaked:** create a new `GOOGLE_CLIENT_SECRET`, disable the old one at Google, and replace
   `GMAIL_TOKEN_KEY`. The new key alone does not help, because the stolen tokens stay valid at Google. COSIT uses a token together with
   the client secret ([gmail.ts](../../src/lib/gmail.ts)). Everyone must connect Gmail again. Ask users to remove COSIT in their Google account.
4. **Data newer than the last backup cannot be restored.** Say so plainly to the people affected.
5. **Keep a record** in [docs/releases](../releases/README.md), also when you decide not to tell anyone, with the reason.

Owner must confirm: a lawyer to call, and how to reach all users if the site is down.
