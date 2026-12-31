<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->


## Enterprise engineering standards

All engineering work follows [the enterprise engineering framework](docs/engineering/ENTERPRISE_ENGINEERING_FRAMEWORK.md), the repository operating manual [CLAUDE.md](CLAUDE.md), and relevant rules in `.claude/rules/`. Read the applicable product, architecture and workflow documents before making changes.

Classify each task by the relevant disciplines, define acceptance criteria and verification, preserve existing requirements and security boundaries, and report actual evidence and gaps. Follow the established branch and approval process; never merge or release without the required owner approval. Do not add technologies just to satisfy the framework's list.
