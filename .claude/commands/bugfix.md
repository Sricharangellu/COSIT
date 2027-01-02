---
description: Find the cause of a bug, prove it with a failing test, and fix it
argument-hint: <issue number or description>
---
Investigate: $ARGUMENTS

Fast mode, unless the files it touches ask for more (`docs/engineering/DECISION_ENGINE.md`). Then run `/decide` on the fix before step 5.

1. **Reproduce** it, or show from code and logs exactly how it happens. If you cannot, say what is missing and stop.
2. **Check for an existing fix** in open pull requests and branches.
3. **Find the cause.** Follow the data from the form to the database. Say which part is responsible, and what else uses it. If it
   happens only on the live site, compare the live schema with the migrations, read-only.
4. **Write a test that fails** because of the bug. Run it and see it fail.
5. **Fix the cause** with the smallest change. If this is the third failed fix, or the design is wrong, stop and compare repairing
   with rewriting: cost, risk, what depends on it, and how to go back.
6. **Run** the new test and the full checks.
7. **Report** the cause, the fix, what else could be affected, and what would have caught it earlier. Add a line to
   `CHANGELOG.md` if users would notice.
