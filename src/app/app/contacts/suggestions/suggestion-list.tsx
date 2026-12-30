"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PeriodFilter } from "@/components/period-filter";
import { Badge, Card, EmptyState, Field, Input, Select, buttonClass, formatDate } from "@/components/ui";
import type { Suggestion } from "@/lib/recruiters";
import type { FormState } from "@/lib/validation";
import { loadSuggestions, saveSuggestedContact, type SuggestionsResult } from "../../gmail-actions";

const COMPANY_HINT = {
  signature: "From their signature.",
  text: "From their email. Please check.",
  known_domain: "From their email address.",
  saved_company: "From your companies, by website.",
};

type Saved = { period: string; field: string };
/** Cards shown at first, and added by "Show more". */
const PAGE = 30;
const ORDER = { recruiter: 0, potential: 1, unknown: 2, automated: 3, transactional: 3, google_voice: 3 };

export function SuggestionList({ saved, initial, today, timeZone }: { saved: Saved; initial: Saved; today: string; timeZone: string }) {
  const [period, setPeriod] = useState(saved.period);
  // Counts up with every Apply, so that the same period can be tried again.
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<SuggestionsResult | null>(null);

  useEffect(() => {
    let live = true;
    loadSuggestions(period)
      .then((r) => live && setResult(r))
      .catch(() => live && setResult({ ok: false, error: "Couldn't load suggestions. Press Apply to try again." }));
    return () => {
      live = false;
    };
  }, [period, attempt]);

  return (
    <div className="space-y-6">
      {result && !result.ok && result.notConnected ? null : (
        <PeriodFilter
          period={period}
          field={initial.field}
          fields={[{ value: initial.field, label: "Last email" }]}
          initial={initial}
          today={today}
          timeZone={timeZone}
          pending={!result}
          onApply={(next) => {
            setResult(null);
            setPeriod(next);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {result && !result.ok && result.notConnected ? null : <p className="text-xs text-slate-500">Each Apply reads Gmail again. In a busy mailbox, Google allows about one check per minute.</p>}
      <Result key={attempt} result={result} timeZone={timeZone} />
    </div>
  );
}

function Result({ result, timeZone }: { result: SuggestionsResult | null; timeZone: string }) {
  const [saved, setSaved] = useState<Record<string, FormState>>({});
  const [skipped, setSkipped] = useState<string[]>([]);
  const [recruitersFirst, setRecruitersFirst] = useState(false);
  const [shown, setShown] = useState(PAGE);

  if (!result) {
    return <p role="status" className="animate-pulse text-sm text-slate-500">Reading your Gmail… this takes a few seconds.</p>;
  }
  if (!result.ok) {
    return (
      <EmptyState title={result.notConnected ? "No suggestions" : "Suggestions could not be loaded"}>
        {result.error}{" "}
        {result.notConnected ? (
          <Link href="/app/settings" className="text-indigo-600 hover:underline">
            Go to Settings
          </Link>
        ) : null}
      </EmptyState>
    );
  }
  const unread = result.suggestions.filter((s) => s.unread).length;
  const more = (
    <>
      {result.more ? (
        <p className="text-sm text-amber-800">This period has more emails than COSIT reads at once. Only the newest 200 were checked. Choose a shorter period to see older ones.</p>
      ) : null}
      {unread ? (
        <p className="text-sm text-amber-800">
          COSIT opens at most 60 emails at once. {unread === 1 ? "1 person" : `${unread} people`} below had none opened, so their details may be missing. Choose a shorter period to find them.
        </p>
      ) : null}
    </>
  );
  const list = result.suggestions
    .filter((s) => !skipped.includes(s.email))
    .sort((a, b) => (recruitersFirst ? ORDER[a.kind] - ORDER[b.kind] : 0) || b.lastAt.localeCompare(a.lastAt));
  if (list.length === 0) {
    return (
      <div className="space-y-3">
        {more}
        <EmptyState title="No one to suggest">
          No real people found in this period of your Gmail who aren&apos;t already contacts. Newsletters and automated senders are
          skipped. Try a longer or another period.
        </EmptyState>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {more}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm font-medium text-slate-900">{list.length === 1 ? "1 suggestion" : `${list.length} suggestions`}</p>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Sort
          <Select className="w-auto" value={recruitersFirst ? "recruiters" : "recent"} onChange={(e) => setRecruitersFirst(e.target.value === "recruiters")}>
            <option value="recent">Most recent first</option>
            <option value="recruiters">Recruiters first</option>
          </Select>
        </label>
      </div>
      <ul className="space-y-3">
        {list.slice(0, shown).map((s) => (
          <li key={s.email}>
            <SuggestionCard s={s} timeZone={timeZone} saved={saved[s.email]} onSaved={(r) => setSaved((all) => ({ ...all, [s.email]: r }))} onSkip={() => setSkipped((all) => [...all, s.email])} />
          </li>
        ))}
      </ul>
      {list.length > shown ? (
        <button type="button" className={buttonClass.secondary} onClick={() => setShown((n) => n + PAGE)}>
          Show more
        </button>
      ) : null}
    </div>
  );
}

function SuggestionCard({ s, timeZone, saved, onSaved, onSkip }: { s: Suggestion; timeZone: string; saved?: FormState; onSaved: (result: FormState) => void; onSkip: () => void }) {
  const save = async (state: FormState, formData: FormData) => {
    const result = await saveSuggestedContact(state, formData);
    if (result.ok) onSaved(result);
    return result;
  };
  const id = s.email.replace(/[^a-z0-9]/gi, "-");

  if (saved) {
    return (
      <Card className="flex items-center justify-between gap-3 bg-green-50">
        <p className="text-sm text-green-800">✓ {saved.message}</p>
        <Link href={saved.link ?? "/app/contacts"} className="text-sm text-indigo-600 hover:underline">
          View contact
        </Link>
      </Card>
    );
  }

  return (
    <Card>
      <ActionForm action={save} resetOnSuccess={false} className="space-y-3">
        <input type="hidden" name="email" value={s.email} />
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900">{s.email}</p>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {s.count} email{s.count === 1 ? "" : "s"} · last in this period {formatDate(s.lastAt, false, timeZone)} · “{s.lastSubject}”
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {s.kind === "recruiter" ? <Badge tone="green">Recruiter</Badge> : <Badge>{s.kind === "potential" ? "Maybe a recruiter, please check" : "Not clearly a recruiter"}</Badge>}
            {s.youReplied ? <Badge tone="indigo">You&apos;ve written to them</Badge> : null}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" htmlFor={`${id}-name`}>
            <Input id={`${id}-name`} name="full_name" defaultValue={s.name ?? ""} required />
          </Field>
          <Field label="Company" htmlFor={`${id}-company`} hint={s.companySource ? COMPANY_HINT[s.companySource] : "Not found in the emails."}>
            <Input id={`${id}-company`} name="company_name" defaultValue={s.company ?? ""} placeholder="Optional" />
          </Field>
          <Field label="Title" htmlFor={`${id}-title`} hint={s.titleSource ? undefined : "Not found in the emails."}>
            <Input id={`${id}-title`} name="title" defaultValue={s.title ?? ""} placeholder="Recruiter, Account Manager…" />
          </Field>
          <Field label="Phone" htmlFor={`${id}-phone`}>
            <Input id={`${id}-phone`} name="phone" type="tel" defaultValue={s.phone ?? ""} placeholder="Optional" />
          </Field>
        </div>
        <div className="flex items-center gap-3">
          <SubmitButton pendingText="Saving…">Save contact</SubmitButton>
          <button type="button" onClick={onSkip} className={buttonClass.secondary}>
            Skip
          </button>
        </div>
      </ActionForm>
    </Card>
  );
}
