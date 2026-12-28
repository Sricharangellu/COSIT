# Security

## The central invariant

Every feature must honor all three layers:

1. **`src/proxy.ts`** refreshes the session cookie and redirects signed-out visitors. Optimistic only, never the boundary.
2. **`requireUser()`** (`src/lib/auth.ts`) at the top of every `/app` page and action, or **`requireWorkspace(id)`**
   (`src/lib/workspace.ts`) for `/w/[id]`. Use the `supabase` client they return: it is bound to the user and narrowed to one
   workspace. An id from the browser proves nothing.
3. **Row-level security** is the real boundary. Business tables carry `workspace_id`, with policies built on
   `workspaces_with('<area>.read' | '.write')`. Links use composite `(id, workspace_id)` foreign keys. `user_id` means who added the
   record. `profiles` and `gmail_connections` belong to one person. `anon` has no table access.

Rules that must never be skipped (approvals, placements, all of finance) are database functions, and those tables have no direct
writes. Never use a service-role key. For a new table follow `docs/architecture/DATABASE_SCHEMA.md`. Mutations are server actions that check
access and validate with Zod (the Google callback is the one route handler that writes).

## Always

- Treat every id and form field from the browser as untrusted.
- Never put secrets, personal data or what people typed into code, logs, errors, tests or commits. Use invented data.
- Only public values get a `NEXT_PUBLIC_` name. New settings go into `.env.example` without a value.
- `security definer` functions set `search_path = ''`, check membership first, and are revoked from `public` and `anon`.
- A change to access, auth or policies gets the checklist in `.claude/agents/security-engineer.md`.
