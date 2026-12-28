# Testing

The layers and commands are in `docs/architecture/EDD.md` under "Testing".

- Add a test at the lowest layer that can catch the problem. A bug fix starts with a test that fails.
- An access change is tested as another user, another workspace, a role without permission, and `anon`.
- Never weaken, skip or delete a test to get a pass. Fix the cause.
- Tests use invented data and local or throwaway databases, never the live site or live database.
- Run `build` and `typecheck` one after the other, and the browser suites one at a time: they share files and ports.
- Report real results. "Not tested" is a valid answer; a pass nobody saw is not.
