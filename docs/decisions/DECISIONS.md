# Decisions

Choices that shape the code, newest first. Add one when a choice is hard to undo or someone will ask why. Do not rewrite old
entries: add a new one that replaces it. Entries marked *recorded later* were read from the code on Dec 23, 2026.

| Date | Decision | Why |
| --- | --- | --- |
| Dec 29, 2026 | **The specialist agents and skills are used in every task they fit**, by the table in section 3 of `CLAUDE.md`. Replaces "called only when needed" of Dec 27 | The owner's decision. Tiny changes still need no agent, which keeps cost and waiting low. *Change when* the cost outweighs what they find |
| Dec 29, 2026 | **PRD version 1.0 is the source for all planning.** It replaces the draft of Dec 23. `docs/product/ROADMAP.md` holds the order of work | The owner's decision. One agreed description of the product, so that every task can be checked against it. *Change when* the owner raises the version |
| Dec 28, 2026 | **One app** for job seekers, companies and finance, not separate services | One release, one sign-in and one set of access rules to keep right. *Change when* one part must be released or scaled on its own, or its failures take the others down |
| Dec 28, 2026 | **One database, separated by workspace**, not one per customer | Every migration, backup and access test happens once, and row-level security keeps workspaces apart. *Change when* a customer's contract or a law demands separate storage, or one workspace slows the others down and indexes do not help |
| Dec 28, 2026 | **Check the database region before the public launch.** Live is in `us-east-1` | Moving means a new project and a data move, which is easiest while few people use it. *Change when* most users are far away, or a law or contract requires another place |
| Dec 28, 2026 | **Scheduled work gets no key that reads everything.** It calls database functions that do one job and return only what that job needs | Nobody is signed in, so a leaked or misused key would open every workspace. The hourly check already works this way. *Change when* a job cannot be written as such a function: then decide on its own narrow database role first |
| Dec 28, 2026 | **No public API yet** | Outsiders would rely on it, so it needs versions, keys, limits and support, and nobody has asked for it. Exports let people take their data with them. *Change when* a customer or partner needs a connection that import and export cannot cover |
| Dec 28, 2026 | **Database changes in two steps:** add first, remove in a later release | The version that is running keeps working, and so does going back one version. *Change when* a removal cannot wait, such as for security: then plan a short interruption with the owner |
| Dec 28, 2026 | **Plain Postgres:** tables, functions and policies in SQL files that also run without Supabase, with a small stand-in for its sign-in | Tests run on any Postgres, and leaving Supabase stays possible. *Change when* a Supabase feature saves clearly more work than replacing it later would cost. Record which one |
| Dec 28, 2026 | **Resume files stay in the database until they grow** | A backup, a restore and a deleted account include them, which separate file storage does not do by itself. *Change when* files make up most of the database (proposal: more than half of its size), or backups and restores become too slow or costly |
| Dec 28, 2026 | **Hidden features only for a limited time.** From now on, each setting that hides one gets an owner and a date to open or remove it. `COSIT_COMPANIES` and `COSIT_JOB_SEARCH` still need theirs | Hidden code still has to be tested, secured and migrated. *Change when* the date passes (proposal: two releases after it was finished): open it, remove it, or record why it waits |
| Dec 27, 2026 | **Launch Phase 1 without a backup.** A one-time exception to "Take a backup first" in [EDD.md](../architecture/EDD.md#deployment), which stays the rule | The owner's decision. Live holds only the owner's account and no job-search records. *Change when* other people's data is about to arrive: before that, regular backups and one tested restore are required |
| Dec 27, 2026 | **Work moves `dev` → `test` → `main`.** Replaces "Short-lived branches into `main`, no `develop` branch" of Dec 23 | Several sessions work at the same time now, and `test` gives a last look before live. Short-lived branches start from `dev` |
| Dec 27, 2026 | **A lead with ten specialist roles, called only when needed** | One agent is enough for simple work. Separate testing and review catch what an author overlooks |
| Dec 23, 2026 | **Serve job seekers and small staffing companies** on one platform, with separate experiences and permissions. **Launch to job seekers first** | The owner's decision. The personal pages have had a user test, and workspaces keep the two apart |
| Dec 23, 2026 | **Release without the remaining features of #9.** Contact export comes first afterwards | The owner's decision. People should be able to take their data with them |
| Dec 23, 2026 | **Warn about duplicate contacts, do not forbid them** (pull request 17) | People can share an email. A unique rule would break "Save anyway" |
| Dec 23, 2026 | **Short-lived branches into `main`, no `develop` branch** | Vercel previews every pull request, and one person approves. Revisit when several people release together |
| Dec 23, 2026 | **Keep Supabase for database and sign-in.** No Clerk or MongoDB | Row-level security relies on Supabase Auth, and the data is relational. A second source of truth adds risk |
| Dec 23, 2026 | **One engineering document** instead of separate architecture, API and testing files | Fewer files to keep true |
| Dec 2026 | **AI comes after billing, with no access of its own** | See [ai-architecture.md](../architecture/ai-architecture.md) |
| Dec 2026 | **Money is whole cents, and approved records are locked** *(recorded later)* | Totals must not drift or change afterwards |
| Dec 2026 | **Rules that must not be skipped live in the database** *(recorded later)* | No screen or API call can get around them |
| Dec 2026 | **Records belong to workspaces, not people** *(recorded later)* | Teams share records, and records outlive an account |
| Dec 2026 | **No service-role key in the app** *(recorded later)* | A mistake in the app cannot reach other people's data |
