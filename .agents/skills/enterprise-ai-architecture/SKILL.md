---
name: enterprise-ai-architecture
description: Rules and steps for AI in Cosit. Use when designing, building, changing or reviewing anything that calls an AI model or prepares for it - drafting, summaries, matching, recommendations, enrichment, agents, prompts, providers, AI usage limits or AI billing - and when a CRM, communication, billing or automation change affects what AI may read or do.
---

# Cosit AI architecture

The full design and its reasons are in `docs/architecture/ai-architecture.md`. Read it before designing or building an AI
feature. This skill is the short version to work from.

## First

1. **Check what exists.** Look for `src/lib/ai/` and for `ai_requests` in `supabase/migrations/`. The document describes a plan,
   so never assume that a file, table or function in it has been built.
2. **Check it is time.** AI is Phase 7, after the core CRM, workspace security and billing. If asked to build it earlier, say what
   is still missing and let the owner decide.
3. **Ask whether it needs AI.** A query, a rule or a template is cheaper and predictable. `match_candidates()` already compares
   skills without a model.

## Rules that do not bend

- **The person's own access.** Start with `requireWorkspace(id)` and `can(...)`, and read with the `supabase` it returns. Never use
  a service-role key. A workspace id from the browser proves nothing.
- **The model gets no tools.** It returns text or data. It never queries, sends, browses or saves.
- **A person confirms every change**, one at a time, through the existing server action or database function. Do not write a second
  path for AI.
- **AI never decides about people or money.** It does not approve candidates, record checks, right to represent or eligibility,
  judge work authorization, reject or rank down candidates, create placements, or change finance records, roles or billing.
- **No interview impersonation and no bulk unsolicited messages.**
- **Record text and model answers are both untrusted.** Keep record text apart from instructions. Check answers with Zod, reject
  ids that were not sent, and show plain text, never HTML.
- **Never send:** `work_status`, `candidate_checks`, `eligibility_note`, tokens, `gmail_connections`, `invitations`, or activities
  with an `external_id` (they come from Gmail, and the privacy page promises not to share them). Leave out email addresses,
  phone numbers and `candidates.notes`. Name the columns, never `select *`.
- **Never log or store prompts or answers.**
- **Off by default** for each workspace, and Cosit must work fully without it.

If a request breaks one of these, stop and explain it to the owner. Do not work around it.

## Building a feature

1. **Describe it in a few lines:** the user's task, its level (read, draft or propose), the permission for the data it reads, the
   exact columns, and what the person does without AI.
2. **Shared parts first**, if missing: the provider interface and one adapter, `ai_settings`, `ai_requests`,
   `start_ai_request` and `finish_ai_request`. Follow the finance migration for tables with no direct writes, and revoke function
   access from `public` and `anon` as every migration here does.
3. **Add the feature** to `features.ts` with its model, prompt version, size limits and schema. Only `run.ts` calls a provider.
4. **Use up the limit before the call.** Count started requests in the database, never tokens reported afterwards.
5. **Handle every failure:** refused, cut off, wrong shape, busy, unavailable. Say what happened, save nothing, and leave the manual
   way open.
6. **Show it as a draft:** marked as AI, editable, with the records it used and a way to discard it.
7. **Test it** (below), then update `docs/architecture/ai-architecture.md` so that it says what is now built.

Read the provider's current documentation before writing an adapter. Model names, prices, limits and data terms change, so do not
rely on memory. No provider has been chosen: that is the owner's decision.

## Tests

- Unit tests with a fake provider for each failure, a wrong shape, an unknown id and a time-out.
- `supabase/tests`: AI off, over the limit, not a member, another workspace, two requests at once.
- Forbidden columns and Gmail activities never reach the prompt.
- Records with planted instructions change nothing.
- At least 20 invented examples, run by hand against the real provider before a model or prompt changes. This costs money, so ask
  first. Never use customers' records.

## Before release

- [ ] The privacy page names the provider and says what is sent and why
- [ ] The provider's terms cover no training, how long data is kept, and data processing
- [ ] A spending limit is set in the provider's account
- [ ] An attorney has reviewed anything that matches or scores candidates
- [ ] Turning AI off, and removing the key, both hide every AI button
- [ ] The owner has approved the migration and the deploy

## Reviewing a change

Work through the rules above against the diff. Then look for the usual misses: a provider SDK imported outside its adapter,
`select *` in context, a key in `NEXT_PUBLIC_*`, a limit checked only in the browser, an answer saved without confirmation, and
record text in a log line.

## Changes that are not AI features

Keep the way open, and build nothing for AI in advance:

- keep rules in the database, with one action or function for each change;
- store where imported text came from;
- keep drafting and sending as separate steps;
- let entitlements hold a number, not only on or off.
