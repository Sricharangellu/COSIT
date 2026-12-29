# Cosit AI architecture

**Status: design only. Cosit has no AI features and no AI provider yet.** They belong to Phase 7, after the core CRM,
workspace security and billing are reliable. This document says how they will fit in, and what earlier phases should
leave in place so that adding them needs no rewrite.

"Today" means the code of Phases 1 to 3 (pull requests 10 to 13). Everything under "To build" is a proposal:
those files, tables and functions do not exist.

The working checklist for anyone building an AI feature is the skill in
[`.agents/skills/enterprise-ai-architecture`](../../.agents/skills/enterprise-ai-architecture/SKILL.md).

## Decisions

| # | Decision | Why |
| --- | --- | --- |
| 1 | AI is a server-side module of this app, `src/lib/ai/`. No separate service, agent framework or vector database. | One app is enough for the planned features. Add a part when a feature proves it is needed. |
| 2 | The model has no access of its own. A feature reads with the signed-in person's Supabase client, so row-level security applies. | The model can never see more than the person who asked. |
| 3 | The model only returns text or data. It cannot call the database, send messages or browse. | Text in a record can try to give the model orders. With nothing to call, the worst result is a bad draft. |
| 4 | A person confirms every change, through the same form action or database function used without AI. | The existing checks, rules and audit log keep working, and there is one way to change a record. |
| 5 | Providers sit behind one small interface, and each feature names its model in configuration. | The provider can change without touching features. |
| 6 | AI is off until an owner or admin turns it on for the workspace. | It sends workspace data to another company. That is the workspace's choice. |
| 7 | Limits count requests, are enforced in the database, and are used up before the model is called. | A limit in the browser or in app memory can be bypassed. |
| 8 | Cosit works fully without AI. | An outage or a used-up limit must not stop anyone's work. |

## What exists today and is reused

| Need | Already there |
| --- | --- |
| Who is asking, and in which workspace | `requireWorkspace(id)` in `src/lib/workspace.ts` returns `supabase`, `user`, `workspace` and `can()` |
| Tenant isolation | Row-level security with `workspaces_with('area.read')`, plus the `x-workspace` header that narrows each page to one workspace |
| Role checks | `role_permissions`: `crm.*`, `recruiting.*`, `finance.*`, `workspace.manage`, `billing.manage`, `audit.read` |
| Safe changes | Server actions built with `changer()` in `src/app/w/[id]/_crm/action-helpers.ts`, and database functions for approvals, placements and finance |
| Input checks | Zod schemas in `src/lib` |
| History | `audit_logs`, written inside the database by `write_audit()` |
| An optional integration that hides itself | `gmailConfigured()` in `src/lib/gmail.ts` |

## How a request works

```
Person clicks "Draft a follow-up"
  │
  ▼
Server action
  1. requireWorkspace(id), then can(...) for the data the feature reads
  2. start_ai_request(...)      database: AI on? within the limits? Records the request
  3. Load context               the person's own client, named columns only
  4. Build the prompt           fixed instructions, kept apart from record text
  5. provider.generate(...)     server only, with a time limit
  6. Check the answer           Zod schema; every id must be one we sent
  7. finish_ai_request(...)     tokens, time and result. Never the text
  │
  ▼
Draft on screen, marked as AI. The person edits it, then saves or discards it
  │
  ▼
The existing action or database function   checks role and rules again, as if typed by hand
```

If any step fails, the person sees what happened and can do the task by hand. Nothing is saved.

## What AI may do

| Level | Meaning | Example | Rule |
| --- | --- | --- | --- |
| 1. Read | Summarizes or explains what the person can already see | Candidate summary | Marked as AI, links to the records it used |
| 2. Draft | Writes something the person may use | Follow-up email | The person edits it and sends it from their own email or WhatsApp |
| 3. Propose | Suggests a change to a record | "Set next follow-up to Friday" | The person confirms each change. Saved by the existing action |
| 4. Act | Changes or sends something with nobody confirming | Workflow agent | **Not allowed.** Needs the workflow engine, its own design and the owner's approval |

At every level, AI never does the following, and never offers a button that does:

- approve a candidate, or record a candidate check, right to represent, candidate agreement or job eligibility;
- decide or guess work authorization, or treat visa status as proof of it;
- reject, hide or rank down a candidate. It may point out matches and gaps for a recruiter to judge;
- create a placement, or approve or change rates, hours, invoices, payments, commissions or splits;
- change roles, members, billing or AI settings;
- help anyone impersonate a candidate, including live answers during an interview;
- send unsolicited bulk messages.

## What data may be sent to a provider

Send the least that the feature needs. Each feature lists its columns in code. Never `select *`.

| Data | Rule |
| --- | --- |
| Job titles, descriptions, skills | Allowed |
| Contact and company names, notes, calls, tasks | Allowed for a feature about that record. Notes can hold anything, so send only those needed |
| Email addresses, phone numbers | Leave out. The app fills them in after the draft comes back |
| Candidate skills, title, experience | Allowed with `recruiting.read` |
| Candidate `work_status`, `candidate_checks`, `eligibility_note` | **Never** |
| `candidates.notes` | Not by default. It may hold visa, health or family details |
| Rates, invoices, payments, commissions, splits | Only for a finance feature, with `finance.read`. Send totals worked out by the database, and never ask the model to do the arithmetic |
| Records that came from Gmail (`activities.external_id` is set) | **Never, for now.** See below |
| Sign-in tokens, `gmail_connections`, `invitations`, keys | **Never** |

**Gmail.** The privacy page promises that Gmail data is not transferred to anyone else. Sending it to an AI provider would
break that. Google's [user data policy](https://developers.google.com/workspace/gmail/api/policy) also limits transfers and
forbids using the data to train general AI models. Before any AI feature uses Gmail data: check that policy again, change the
privacy page, ask each connected person for consent, and confirm the provider does not train on it. Cosit also stores only
email headers, so the "AI email summaries" on the pricing page would need message bodies, which it opens only to find a signature, with fixed rules, and never keeps.

**Before the first AI feature is released**, the privacy page must name the AI provider and say what is sent and why.
The provider's terms must cover no training on our data, how long it keeps data, and a data processing agreement.

## Security

- **Record text is untrusted.** A job description, a pasted email or an incoming WhatsApp message can contain "ignore your
  instructions". Keep it apart from the instructions, and assume that some of it will still work. Decision 3 is the real
  protection, not the wording of the prompt.
- **Answers are untrusted too.** Check the shape with Zod. Reject any id that was not in the request. Show answers as plain
  text, never as HTML, and do not turn addresses in them into links or images.
- **Keys** live in server environment variables, never `NEXT_PUBLIC_*`, and the module starts with `import "server-only"`.
- **No service-role key.** The app does not use one today, and AI is not a reason to start.
- **Logs** hold the feature, time, size and error code. Never prompts, answers or record text.

## To build

### Module

```
src/lib/ai/
├── provider.ts        the interface, and aiConfigured()
├── providers/<name>.ts  one adapter. Add a second only when it is needed
├── features.ts        every feature: permission, level, model, prompt version, size limits, schema
├── context.ts         loads the named columns for each feature
└── run.ts             steps 1 to 7 above, the only caller of a provider
src/app/w/[id]/_ai/    server actions and the draft panel
```

```ts
export type AiRequest<T> = {
  model: string;
  instructions: string;      // ours, fixed per prompt version
  data: string;              // record text, untrusted
  schema: z.ZodType<T>;
  maxOutputTokens: number;
  signal: AbortSignal;       // time limit
};

export type AiResult<T> =
  | { ok: true; value: T; usage: { inputTokens: number; outputTokens: number } }
  | { ok: false; reason: "refused" | "cut_off" | "invalid" | "busy" | "unavailable"; usage?: { inputTokens: number; outputTokens: number } };

export interface AiProvider {
  generate<T>(request: AiRequest<T>): Promise<AiResult<T>>;
}
```

The adapter turns the provider's errors into those reasons. Features never import a provider's SDK.
Calls run inside the server action at first. Check the time limit of the Vercel plan and set the request limit below it.

### Tables

Both have `workspace_id`, row-level security and no direct writes, like the finance tables.

**`ai_settings`**: one row per workspace. `enabled` (default false), who changed it and when. Changed by a function that needs
`workspace.manage` and writes the audit log.

**`ai_requests`**: one row per request, and the only count of AI use. Phase 5 billing reads from it and does not keep a second count.

| Column | Notes |
| --- | --- |
| `id`, `workspace_id`, `user_id`, `created_at` | `user_id` becomes null when the account is deleted, as elsewhere |
| `feature`, `model`, `prompt_version` | To trace a bad answer to what produced it |
| `status` | `started`, `done`, `failed` |
| `reason`, `input_tokens`, `output_tokens`, `duration_ms` | Filled in at the end. For cost and health only, not for limits |
| `outcome` | `used` or `discarded`, when the person decides |

People see their own rows. `audit.read` shows the workspace's rows. No prompt or answer is stored: a draft that someone
saves becomes a normal record.

### Limits

`start_ai_request` runs in one transaction. It locks the workspace's settings row, checks membership, that AI is on, the
requests this person made in the last minute, and the workspace's requests this month against its plan. Then it adds the row.

**Limits count started requests, not tokens.** The app talks to the database as the signed-in person, so anyone could call
`finish_ai_request` themselves and report zero tokens. Counting starts makes that pointless. Each feature has a fixed maximum
size, so a number of requests is also a maximum cost. A request that fails still counts, unless testing shows this is unfair.
Compare the total with the provider's bill each month, and set a spending limit in the provider's account as a last stop.

### Work without a person present

Scheduled or automatic AI has no signed-in person, so row-level security has nobody to check. That is why level 4 waits.
The workflow engine must first answer: on whose behalf does a run act, with which permissions, what happens when that person
leaves, and how is a run retried without doing the work twice? Giving a worker the service-role key is not the answer.

## Features and order

| Order | Feature | Level | Needs | Note |
| --- | --- | --- | --- | --- |
| 1 | Follow-up draft for a contact | 2 | `crm.read` | Best first: little data, useful to both workspace types, and a person sends it |
| 2 | Job description analysis | 1, 3 | `recruiting.read`; `recruiting.write` to save | Fills in the job form from pasted text |
| 3 | Follow-up recommendations | 3 | `crm.read`, `crm.write` | Plain rules on `next_follow_up` and `last_contacted_at` come first. AI only words the reason |
| 4 | Candidate summary | 1 | `recruiting.read` | |
| 5 | Resume-to-job matching | 1 | `recruiting.read` | `match_candidates()` already compares skills without AI. AI may explain a match. Needs file storage and a legal review |
| 6 | Pipeline insights and business reports | 1 | The area's read permission | The database works out every number |
| Later | Contact enrichment | 3 | `crm.write` | Needs a lawful outside data source |
| Later | Workflow agents | 4 | | See above |

**Legal review.** Some places regulate software that helps choose candidates. New York City, for example, has rules on
automated employment decision tools. Ask an employment attorney before releasing matching or anything that scores people.
This document is not legal advice.

## Testing

- **Unit (every push):** a fake provider covers each `AiResult` reason, bad shapes, unknown ids and time-outs. No network.
- **Database (`supabase/tests`):** AI off, over the limit, not a member, another workspace's rows, and two requests at once
  when one is left.
- **Context:** a test for each feature proves that forbidden columns and Gmail records are not in the prompt.
- **Hostile text:** records with planted instructions. The answer must stay in shape and nothing may change.
- **Quality:** at least 20 invented examples per feature, with what a good answer must and must not contain. Run them by hand
  against the real provider before changing a model or prompt, since they cost money. Never use customers' records.

## What earlier phases should leave in place

- **Phase 4, communication:** store where a message came from, so that AI can leave out sources it may not use. Drafting and
  sending stay separate steps.
- **Phase 5, billing:** entitlements hold a number per workspace and feature, so an AI request limit is one more row.
- **Phase 6, WhatsApp Business:** treat incoming text as untrusted. Check Meta's current rules on AI before using it there.
- **All phases:** rules stay in the database, and each change has one action or function that AI proposals can reuse.

## Rollback

Turn AI off for a workspace in its settings, or everywhere by removing the provider key: `aiConfigured()` then hides every AI
button. The tables only add to what exists, so the previous app version keeps working.

## Open decisions for the owner

1. **Provider.** Compare on: no training on our data, how long data is kept, a data processing agreement, answers that follow a
   schema, and quality and price on our own examples. Check current terms when Phase 7 starts.
2. **Which plans include AI**, and how many requests. The pricing page promises AI in Premium, "coming soon".
3. **Whether Gmail data may ever be used**, given the promise on the privacy page.
4. **Who does the legal review** for candidate matching.
