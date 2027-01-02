# COSIT modules

COSIT is one app with one database, divided into modules. Each file and each table has one owner. The list that counts is
[`scripts/boundaries/modules.mjs`](../../scripts/boundaries/modules.mjs). `npm run boundaries` checks it, also in CI.

| Module | Owns |
| --- | --- |
| `identity` | Accounts, workspaces, members, roles, invitations, the audit log |
| `crm` | Companies, contacts, tasks, activities |
| `recruiting` | Jobs, submissions, candidates, interviews, offers, placements and their history |
| `finance` | Rates, hours, invoices, payments, expenses, splits |
| `matching` | Resumes, facts and preferences, job scores, reading a job link |
| `gmail` | The Gmail connection and suggested contacts |
| `lists` | Filters, saved views, search |
| `pages` | Pages that combine modules, such as the dashboard. Owns no table |
| `shared` | Interface parts, validation, time zones, errors. No business table |

The module decides, not the folder: `/app` and `/w/<id>` show the same tables to different people.

## The rules

1. **Tables:** only the owner calls `.from("its_table")`. Everyone else calls a function in a file that the owner opens, or a database function.
2. **Code:** other modules import only the files under `open` in the map.
3. **Joins:** a query may read a few columns of another module in the same call, `select("title, client:companies(name)")`, only between the modules under `joins`. Otherwise
   people would load records one by one, which is slower.
4. **Layers:** `src/lib` imports nothing from `src/app` or `src/components`. `/app` and `/w` never import each other.
5. A new file or table needs an owner. The name of a table stands in the query, not in a variable.

## When the check fails

| It says | Do this |
| --- | --- |
| `read` or `write` of a table | Look for a function in the owner's open files. If there is none, add one beside the owner's other queries, and open that file in the map |
| `import …: private to …` | Use an open file, or move what both need to `shared` |
| `join …` | Ask the owner module for the value, or add the pair to `joins` with the reason in the pull request |
| `no module` or `no module owns it` | Add the file or the table to the map |
| `No longer true` | Well done. `node scripts/check-boundaries.mjs --prune` |

`known.json` lists the crossings from before the check, with how often each occurs in a file. Nothing may be added, not even in exchange for another line: CI compares it with the branch the pull request goes into. A renamed file keeps its own lines. Renaming a private file that others import does not: give it an open file first.
Take out the ones in the files you change anyway.

## Shared helpers

| Need | Use |
| --- | --- |
| Read one or several records, or show the error page | `must()`, `maybe()` in `src/lib/query.ts` |
| Read more than 1,000 records | `all()` in `src/lib/query.ts` |
| A list with filters, order and pages | `loadList()` in `src/app/app/_components/list-data.ts` |
| Companies by name, adding the missing ones | `companyIds()` in `src/app/app/_lib/company-ids.ts`, and for a workspace `companyId()` in `_crm/action-helpers.ts` |
| Save only if nobody changed the record meanwhile | `openEdit()` in `src/app/app/_lib/action-helpers.ts` |
| An action in a workspace | `changer()` and `open()` in `src/app/w/[id]/_crm/action-helpers.ts` |

## What the check does not see

- SQL: functions, views and triggers read several modules. That is their purpose, and it is reviewed by hand.
- A client or a query that is hidden inside a helper, such as a function that takes the name of a table.
- A query written in an unusual way: `const { from } = supabase`, a direct call to the REST address, or a write on a query that was stored first (it counts as a read).
- A join through a column, `job:job_id(title)`, when the columns stand in a constant.
- More names from a private file that is in `known.json` for this file already.
- A wider map. Adding to `open` or `joins` passes, so the pull request gives the reason and the reviewer checks it.
- A helper that exists already under another name.

It is a rule of design, not of security. [Row-level security](EDD.md#security) decides who sees what.

## A service of its own

Not now. One app is simpler to change, test and run. Take a module out only when a measurement shows that it needs its own scaling, isolation or releases.
