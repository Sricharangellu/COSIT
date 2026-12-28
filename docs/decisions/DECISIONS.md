# Decisions

Choices that shape the code, newest first. Add one when a choice is hard to undo or someone will ask why. Do not rewrite old
entries: add a new one that replaces it. Entries marked *recorded later* were read from the code on Dec 23, 2026.

| Date | Decision | Why |
| --- | --- | --- |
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
