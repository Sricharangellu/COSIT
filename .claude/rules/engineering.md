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
