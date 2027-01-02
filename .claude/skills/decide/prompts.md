# Texts for /decide

Fill in `<...>`. All voters get the same file and the same text. Never add your own preference.

**The question, as a file outside the repository**
> Question: `<one sentence>`. Repository `<folder>`, commit `<commit>`. Mode `<mode>`, because `<reason>`. PRD `<section>`.
> Facts, each with its source: `<list>`. Options: `<A, B, C, each in a line or two>`.

**Voter, round 1**
> You are one independent voter. Read `<file>`. Read-only: change no files, start no other agents. At most 350 words: your choice, evidence with file and line, assumptions, the main
> risks of your own choice, and what you did not check. Do not guess what others answer.

**Voter, round 2, sent to the same agent**
> Read `<file with all votes, objections and the combined design>`. At most 180 words: the strongest objection to your own vote and your answer, your final vote, and the one thing you would change.

**Red team (Critical)**
> You did not propose this. Read `<file>`. Break the favorite: who could misuse it, what fails, what happens at the same moment, what cannot be undone. Findings by severity, each with the exact
> situation. Read-only.

**Evaluator**
> You proposed nothing. Read `<files, with the red team's result>`. Check the main claims in the code. Is it in proportion, and is something missing that the owner asked for? Verdict first:
> accept, accept with changes, or reject. At most 300 words. Read-only.

**Scores, only if two or more options are left**
> Score each option from 1 to 10 for security and correctness, reliability and scalability, maintainability, value, performance, cost (10 = cheapest). One line for each option: `OPTION,sec,rel,main,val,perf,cost`.

Averages, from a file with lines `agent,OPTION,sec,rel,main,val,perf,cost`:

```bash
awk -F, '{s=$3*.3+$4*.2+$5*.15+$6*.15+$7*.1+$8*.1; print $1,$2,s; t[$2]+=s; n[$2]++} END {for (o in t) print "average",o,t[o]/n[o]}' scores.csv
```

Check the form before pushing, with the description in a file and the work committed:

```bash
git fetch origin dev && BASE_REF=dev HEAD_REF=$(git branch --show-current) BODY="$(cat description.md)" node scripts/check-decision.mjs
```
