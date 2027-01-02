---
name: decide
description: Run a COSIT product or engineering decision through the decision engine with the agents that are really available, and write the record. Use before any Standard or Critical work, and when options compete.
argument-hint: <question to decide>
---
Decide: $ARGUMENTS

Rules, modes, limits and weights: `docs/engineering/DECISION_ENGINE.md`. Read it first. You are the lead. Build nothing here.

1. **Check what you can really start.** List the agent types this session offers and compare them with `.claude/agents/`. Note whether they can run
   in parallel, and which roles are missing. If you cannot start agents, say so, work through the role files yourself, mark every view "not independent", and
   do not approve: the owner decides.
2. **Is it decided already?** Search `docs/decisions/DECISIONS.md`, `docs/engineering/decisions/`, the PRD and open pull requests. If yes, use that and stop.
3. **Mode.** Name it and why, from the kind of work and the files it touches. Fast: give your analysis and go to step 9.
4. **Question.** One sentence, the PRD section, facts with their source, and the options you see. Critical needs at least two that compete.
5. **Independent votes.** Start the voters in one go, each with the same facts and **without** your preference or another agent's answer. Each returns its
   choice, evidence, assumptions, risks and what it did not check. Ask for read-only work.
6. **Debate.** Give all votes to the same agents. Each answers the strongest objection to its own choice, and votes again. Critical: one voter also gets the task of
   arguing against the favorite. If an agent cannot be continued, start a new one with that agent's first answer, and say so in the record. Stop at the limit of the mode.
7. **Challenge.** Critical: a new agent as red team tries to break the favorite. Both modes: a new agent that proposed nothing evaluates, and checks the main claims
   in the code. Answer every serious finding, or change the option.
8. **Scores,** if two or more options are still open. Each voter scores alone. Calculate with a command, not in your head.
9. **Decide as the lead.** Check yourself the claims the choice rests on. An open Critical or High finding means no. Name what the owner has to approve, and ask.
10. **Record** from `docs/engineering/decisions/TEMPLATE.md`, and a line in its `README.md`. A lasting choice also goes into `DECISIONS.md`. Fill in "Who took part" from the
    runs that took place. Fast: one line in the pull request.

Report: the decision, who took part and who did not, dissent, what the owner must approve, and the next step: `/execute-task`.
