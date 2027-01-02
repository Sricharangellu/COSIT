# How a task moves from idea to release

The path every task follows. The four controls, phases and rules are in [CLAUDE.md](../../CLAUDE.md), the roles in `.claude/agents/`.

```mermaid
flowchart TD
    A["Task received"] --> B["CTO: inspect task board and repository"]
    B --> M0["Choose the mode: Fast, Standard, Critical"]
    M0 --> C{"New idea or feature?"}
    C -->|Yes| D["Product Manager"]
    C -->|No| E["Assess scope"]
    E --> X{"Small, clear fix?"}
    X -->|Yes| I["Create implementation plan"]
    X -->|No| F["Solution Architect"]
    D --> F
    F --> G{"UI changes?"}
    G -->|Yes| H["UX Designer"]
    G -->|No| I
    H --> I
    I --> Y{"Significant or hard to undo?"}
    Y -->|Yes| Z["Owner approves the plan"]
    Y -->|No| J["Delegate engineering tasks"]
    Z --> J
    J --> K["Frontend / Backend Engineers"]
    K --> L["Security review when applicable"]
    L --> M["QA Engineer"]
    M --> N{"Tests pass?"}
    N -->|No| K
    N -->|Yes| O["Independent Code Reviewer"]
    O --> P{"Review approved?"}
    P -->|No| K
    P -->|Yes| Q["Technical Writer"]
    Q --> R["DevOps Release Engineer"]
    R --> S{"Production approval?"}
    S -->|No| T["Keep verified changes in test"]
    S -->|Yes| U["Deploy and smoke test"]
    U --> UU{"Live site works?"}
    UU -->|No| UR["Go back to the previous version"]
    UU -->|Yes| V["Update task board and changelog"]
    UR --> V
    T --> V
    V --> W["Report to the owner"]
```

## Starting

Start Claude Code in a folder whose branch has `.claude/agents/`, because agents are loaded when a session starts. Then ask in plain words:

- "Take card 14 from start to finish"
- "Research this idea and create tasks"
- "Review sign-in for security problems"
- "Prepare the next release"

## Notes

- **The mode says how a decision is made:** who votes, who checks, and what is written down. See [DECISION_PROCESS.md](DECISION_PROCESS.md).
- **Small tasks take the short way.** One agent can do the steps itself, but is never the only reviewer: the owner looks at the
  pull request before it is merged. Every change to code gets a separate `code-reviewer`.
- **After a failure, find the cause first.** A fix goes through security, QA and review again. After three failed tries, stop and tell the
  owner.
- **Owner approval** is needed for the plan of significant work, for each merge, and for anything on live. These are separate decisions.
- **"Test" is the `test` branch and its preview**, the last step before live. A task waiting there is in QA, not Done.
- **The report says what really happened**, including steps that were skipped or not tested.
