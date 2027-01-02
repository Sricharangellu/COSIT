# Our own encrypted daily backup on the owner's Mac, and Supabase Pro before others are invited

| | |
| --- | --- |
| **Date, commit read** | Jan 2, 2027, `17066ec` |
| **Mode** | Critical: a copy of sensitive customer data, and production. The process is [DECISION_ENGINE.md](../DECISION_ENGINE.md) |
| **Decision** | D: versioned scripts that back up, restore, compare and encrypt on the owner's Mac. Supabase Pro in addition, before the first invitations |
| **Owner's approval** | Jan 2, 2027: buy Supabase Pro later, before the first invitations. Pending: installing the scripts, the program `age` and the second copy |
| **Status** | In progress: built and tested with invented records. Not installed, and no run against live |

## Problem

PRD 14 and AC-28, card 13: "backups run regularly and one was restored successfully into a separate database". The free plan of Supabase has no
backups. Copies were made by hand, on one Mac. The approved order of work allows no new change on live before a tested backup.

## Options and independent votes

- **A:** only Supabase Pro: daily, kept 7 days, from $25 a month, about $10 more with the test project running. Deleting the project deletes its backups.
- **B:** only scripts on the owner's Mac, on a schedule.
- **C:** a scheduled run on GitHub that encrypts and uploads.
- **D:** B now, and A before the first invitation.
- **E:** by hand, versioned and encrypted.

Round 1, each alone: `solution-architect` D (A proves no restore and ends with the project). `security-engineer` D (and checks the server's certificate, and keeps the private key off the
Mac). `devops-release-engineer` D (and an alarm when nothing ran).

## Who took part

Five agent runs on Jan 2, 2027: the three voters (two rounds each), a separate `security-engineer` as red team, and a separate `solution-architect` as evaluator. The lead is the main session and wrote the merged
design. Nobody from `backend-engineer` voted. Reviews of the finished code: see Evidence.

## Debate

One round. The architect gave up the private key in the Mac's keychain. Instead each file is also encrypted for a key that exists for one run and proves that the file opens.
The release engineer argued as devil's advocate for A today and no schedule on a laptop, and then voted: A now if the owner accepts the cost, and B beside it. That question went to the owner, who chose: later, before the first invitations.

## Evaluator

Ran the main claims on a local Postgres 16. Confirmed: a list and a dump of the same moment, equal sums after a restore, encryption. Refuted: the first idea for comparing tables, rules and rights, which
raised false alarms and missed a dropped index. It now uses `supabase/tests/structure.sql`. **Accept with changes**; all were made, except that the second folder was kept, because it is a few lines.

## Red team

| Weakness | Answer |
| --- | --- |
| A run that hangs blocks all later ones | Time limit, lock, and a second job that only watches |
| Deleting old files can remove the last useful one: live emptied, or the key lost | No deleting after a sharp drop or without a recent test of the key; the file tested last always stays |
| The copy restores on a plain Postgres, but not into Supabase, or gives visitors rights | `recover.sh`, tested with Supabase's roles and wide default rights. A real project still has to be tried |
| A change at Supabase could make every check fail, and no copy would be kept | Kept as "not verified", with an alert, and never counted |
| Alerts may not appear | The installer stops unless the owner saw a test alert |
| The copies made by hand are not covered | Delete after the first good backup, with the owner's yes |

## Scores

Default weights, from round 1. Each column one voter.

| | architecture | security | operations | **Average** |
| --- | ---: | ---: | ---: | ---: |
| A | 7.05 | 7.30 | 8.10 | **7.48** |
| B | 7.10 | 6.40 | 6.85 | **6.78** |
| C | 5.55 | 5.55 | 5.65 | **5.58** |
| D | 8.00 | 7.80 | 7.75 | **7.85** |
| E | 5.70 | 5.75 | 5.75 | **5.73** |

## Consensus and dissent

Three of three for D. **Dissent:** `devops-release-engineer` scored A (8.10) above D (7.75) and wants Pro now, with the Mac only weekly. Risks that stay: nobody notices a Mac that is off or lost; the
Mac holds a password with full rights to live, and any program the owner runs there can read it from the keychain without a question; up to a day of work can be lost. Restoring runs what is in a backup as the Mac's user, so only files from our own two folders may be opened.

## Decision and reason

D. Pro alone would leave every copy in the hands of the account that an accident or an attacker would hit, and card 13 asks for a proven restore. A laptop alone is no place to rely on once others use COSIT. C was
rejected because it puts the live password into the automation of a public repository.

*Change when* Pro is bought (the Mac may then run weekly), COSIT gets a server for such work, or the database is too large to restore in 30 minutes.

## Evidence

**Reviews of the code**, each a new agent run that had built nothing: `code-reviewer` and `security-engineer` asked for changes, `qa-engineer` rejected the first version. None found a wrong copy called good. They found alerts that
could stay silent (a full disk, one alert hiding another, macOS ending the message with the job), false alarms while people save, a wrong file checked, and old files left or deleted wrongly in the second
folder. Each finding was fixed, with a test where it can be tested without a Mac. Second look on Jan 2: `code-reviewer` and `security-engineer` **approve**, no finding above Low is open. `qa-engineer` rejected once more, because the last edit had broken `open`; after the fix and a full run it **accepts**. Two Low points stay: a damaged file in the second
folder is found by `check`, but not replaced by itself, and a full `/tmp` is reported as "differences".

`scripts/backup/`, `npm run test:backup`: passed on Postgres 17.12 with bash 5 and with bash 3.2.57, the version of macOS. **Not checked:** anything on a Mac (keychain, schedule, alert, FileVault check), the
certificate check against Supabase, the connection through its pooler, and recovery into a real project. The first supervised run and a rehearsal have to show these.
Supabase's [backups](https://supabase.com/docs/guides/platform/backups) and [prices](https://supabase.com/pricing), read on Jan 2, 2027.
