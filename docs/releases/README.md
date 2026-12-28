# Releases

One page per release, named `<date>-<name>.md`, and one per incident, named `incident-<date>.md`. `CHANGELOG.md` says what changed for users;
the page here records how it went out. The steps are in [EDD.md](../architecture/EDD.md#deployment), and `/review-release` checks readiness.

No release has a page yet. The first will be Phase 1 (#15), described in
[PROJECT_STATUS.md](../product/PROJECT_STATUS.md#next-phase-1-launch-to-job-seekers).

## What a release page contains

- Date, pull request, commit, and who approved it
- Database versions applied, and the backup taken before
- Settings changed: names only, never values
- What was checked on the live site, and what was not
- The way back for code and for data
- Problems found afterwards
