# Documentation

| Folder | Holds |
| --- | --- |
| `docs/product/` | What COSIT must do (`PRD.md`, the source for planning), what is missing and in which order (`ROADMAP.md`), what is live (`PROJECT_STATUS.md`) |
| `docs/architecture/` | How it is built, tested and deployed (`EDD.md`), tables and roles (`DATABASE_SCHEMA.md`), AI design |
| `docs/engineering/` | How to build consistently (`DESIGN_SYSTEM.md`), how a task moves (`WORKFLOW.md`), how decisions are made (`DECISION_PROCESS.md`, records in `decisions/`), what to do when COSIT is broken (`RUNBOOK.md`) |
| `docs/decisions/` | Why it is like this (`DECISIONS.md`). Add entries, never rewrite old ones |
| `docs/releases/` | One page per release or incident |
| `CHANGELOG.md` | What changed for people who use or run COSIT |

- In the same pull request, add a line to `CHANGELOG.md` and correct the documents the change made untrue. No others.
- Say each thing in one place and link to it. Update an existing document before creating a new one.
- Check every command, path, table and setting against the code. Mark plans as plans.
- Plain words and short sentences. No personal data, keys or invented results.
