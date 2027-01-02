# Engineering

## How a request flows

- **Reads:** Server Components call the access function, query, and render.
- **Writes:** Server Actions: access check → `parseForm(schema, formData)` → query or `rpc` → map the error by SQLSTATE →
  `revalidatePath`. Forms use `src/components/action-form.tsx` and a `FormState`. Workspace actions build on `open()` and
  `changer()` in `src/app/w/[id]/_crm/action-helpers.ts`.
- **Route handlers** exist only under `src/app/auth/*`.

## Code conventions

- Pure rules live in `src/lib` (`domain.ts`, `crm.ts`, `recruiting.ts`, `finance.ts`) with a test beside them. No I/O there.
- `src/lib/types.ts` and the unions in `domain.ts` mirror the migrations by hand. Change them together.
- `@/*` means `src/*`. Files that import `server-only` never go into Client Components.
- Gmail stays hidden until `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GMAIL_TOKEN_KEY` are all set.

## Failures

- Check the result of every database call. A failed read shows an error, never an empty list. A failed save says nothing was saved.
- Calls to other services have a time limit.
- Expect more than 1,000 rows: Supabase returns no more than that at once.

## Modules

- Every file and table belongs to one module: `scripts/boundaries/modules.mjs`. Another module's table is reached only through a function in a file that module
  opens, or a database function. `npm run boundaries` checks it. What to do when it fails: `docs/architecture/MODULES.md`.
- Never add a line to `scripts/boundaries/known.json`. Do not widen `open` or `joins` in the map only to get a pass: say in the pull request why the module should offer it.
- Before writing a helper, search the module that owns the data, and the table of shared helpers in `MODULES.md`.

## Many people, much data

- **Queries:** no query inside a loop over records. Every list has a page or a limit, or uses `all()` when it needs everything. A new filter, order or foreign key gets
  an index, checked with `explain` on many rows **as a signed-in person**, because the access rules change the plan.
- **Two at once:** never read a value, decide, and then write. Let the database decide: a unique index, one conditional `update`, or a function that locks the row first.
  Test it with two connections, as `scripts/test-db.sh` does.
- **Twice:** whatever can be repeated (a payment, an incoming call from another service, a job that is tried again) carries a key, and a unique index refuses the second.
  `record_payment()` is the example.
- **Ownership:** a check that someone is signed in is not enough. Test the action with the id of another person's and another workspace's record.
- **Stateless:** any copy of the app can answer any request. Nothing that must last or be shared is kept in memory or on the server's disk. The session is in the cookie, everything else in the database.
- **Slow work:** sending email, making PDFs and calling AI do not run inside a request. There is no job queue yet: the first feature that needs one starts with that decision.
- **Migrations:** begin with `set lock_timeout`, so that a waiting change gives up instead of stopping the site. On a table with many rows, build an index with `concurrently` in a file of its own, add a
  constraint as `not valid` and validate it afterwards, and fill columns in parts.
- **A service of its own** only when a measurement shows that one module needs its own scaling, isolation or releases. Put the numbers in the decision record.
