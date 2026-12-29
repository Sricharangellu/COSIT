# Risks and incidents

Likelihood and effect are the writer's estimate, not a measurement. Owner must confirm them. "Live", "On dev", "Switched off" and "Planned"
are explained in the [README](README.md).

## Risks

| Risk | Likelihood | Effect | In place | Missing |
| --- | --- | --- | --- | --- |
| **Data is lost for good**: a wrong change, a deleted project, a fault at the supplier | Medium | High | Each database change is [one transaction](../../supabase/release/apply.sql), with a [trial](../../supabase/release/trial.sql) first | Regular backups and a second copy. One backup by hand exists since Dec 29, 2026, [tested](../engineering/RUNBOOK.md#back-up-and-restore). The owner decided on Dec 27, 2026 to launch without one, while live held only their own account. **Live now has [three accounts](../product/PROJECT_STATUS.md).** Owner must confirm whose they are. |
| **An owner account is taken over** | Low to medium | High: all data | Keys are outside the repository | Proof of two-step sign-in, a list of accounts, a regular review |
| **One user sees another's data** | Low | High | Live: [row-level security](../../supabase/migrations/20261221000000_init.sql) and [tests](../../supabase/tests/rls_test.sql) on every pull request | An outside security test |
| **Gmail tokens are stolen** | Low | High: the permission allows reading whole mailboxes | Live: encrypted, key kept apart, read-only permission ([gmail.ts](../../src/lib/gmail.ts)) | A schedule for replacing the key |
| **COSIT reads or keeps more of a mailbox than people expect** | Live: low. Once the code on dev is live: medium | High | Live: headers only. On dev: at most 60 emails opened per check, no text stored, own rows only, and the privacy page says so. [Details](DATA.md#gmail) | A lawyer's review, Google's review, and deletion after 90 days that does not wait for a sync |
| **A user's password is guessed or reused** | Medium | Medium | Supabase Auth and its limits | Two-step sign-in for users, limits of our own |
| **Someone whose details are stored objects**: a contact or, on dev, a person found in a user's Gmail | Medium | Medium | Users can delete contacts. Disconnecting Gmail deletes the suggestions | A way to answer, and legal advice |
| **The privacy page promises something else than COSIT does** | High: true today | Medium | [DATA.md](DATA.md#the-privacy-page) lists the differences | Corrected text, a lawyer's review |
| **An account is not deleted in time** | Medium | Medium | The database removes personal records with the account, [partly tested](DATA.md#how-long-and-how-it-is-deleted) | Written steps, a record of requests |
| **Personal data in logs** | Low | Medium | Live: only place, code and reference ([log.ts](../../src/lib/log.ts)) | Next.js can still log a message for errors nobody handled |
| **COSIT is down and nobody notices** | High until monitoring is live, then low | Medium | On dev: [hourly check](../../.github/workflows/monitor.yml) | Any check of live today. On the free plan, an unused database also pauses |
| **A bad change reaches live** | Medium | High | Live: [CI](../../.github/workflows/ci.yml) and [branch rules](../BRANCHING.md) | A lock on `main`, a second person |
| **A package or tool brings in harmful code** | Low to medium | High | Live: lock file, `npm audit`, [Dependabot](../../.github/dependabot.yml) | A review of new packages by someone else |
| **An AI tool reads or changes too much** | Medium | High | The connection in [.mcp.json](../../.mcp.json) is read-only, [settings](../../.claude/settings.json) ask before known commands that change the database, and a [hook](../../.claude/hooks/guard-files.mjs) protects secrets and old migrations from the edit tools only | A technical block on changes through the command line. A connection that cannot see real records |
| **The owner is unavailable** | Medium | High | On dev: the [runbook](../engineering/RUNBOOK.md) | A deputy with emergency access |

**First to fix:** regular backups before more people use COSIT, two-step sign-in everywhere, and the privacy text.

## Incidents

For any incident follow [/incident-response](../../.claude/skills/incident-response/SKILL.md). The [runbook](../engineering/RUNBOOK.md) (on dev)
adds the steps for an outage, errors, going back a version and replacing keys. Its hourly check and list of errors work only once the code on
dev is live. They do not cover these points:

1. **Write down when you learned of it.** Legal deadlines can start then. Ask a lawyer at once which apply and who must be told.
2. **Decide whose data it is.** Contacts and candidates count too and, once the code on dev is live, people found in a user's Gmail. COSIT may
   have no other link to them than the user.
3. **Gmail tokens and their key both leaked:** create a new `GOOGLE_CLIENT_SECRET`, disable the old one at Google, and replace
   `GMAIL_TOKEN_KEY`. The new key alone does not help, because the stolen tokens stay valid at Google. COSIT uses a token together with
   the client secret ([gmail.ts](../../src/lib/gmail.ts)). Everyone must connect Gmail again. Ask users to remove COSIT in their Google account.
4. **Data newer than the last backup cannot be restored.** Say so plainly to the people affected.
5. **Keep a record** in [docs/releases](../releases/README.md), also when you decide not to tell anyone, with the reason.

Owner must confirm: a lawyer to call, and how to reach all users if the site is down.
