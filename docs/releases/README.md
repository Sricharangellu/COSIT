# Releases

One page per release, named `<date>-<name>.md`, and one per incident, named `incident-<date>.md`. `CHANGELOG.md` says what changed for users;
the page here records how it went out. The steps are in [EDD.md](../architecture/EDD.md#deployment), and `/review-release` checks readiness.

| Release | What |
| --- | --- |
| [Dec 29, 2026](2026-12-29-launch.md) | Launch for job seekers |
| [Dec 29, 2026](2026-12-29-monitoring-gmail.md) | Monitoring, Gmail suggestions and fixes |
| [Draft, not released](draft-submissions-table.md) | Job search data, submissions table, vendors and search |

## What a release page contains

- Date, pull request, commit, the version before it, and who approved it
- Database versions applied, and the backup taken before
- Settings changed: names only, never values
- What was checked on the live site, and what was not
- The way back for code and for data: does the version before work with the new database, and does it answer the hourly check?
- Problems found afterwards
