"use client";

import Link from "next/link";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FormContext } from "@/components/form-context";
import { PeriodFilter } from "@/components/period-filter";
import { Badge, Card, EmptyState, Field, Input, Select, buttonClass, formatDate } from "@/components/ui";
import type { Suggestion } from "@/lib/recruiters";
import { DEFAULT_SUGGESTION_VIEW, matchesSuggestion, orderSuggestions, type SuggestionView } from "@/lib/gmail-suggestion-view";
import type { FormState } from "@/lib/validation";
import { loadSuggestions, saveSuggestedContact, type SuggestionsResult } from "../../gmail-actions";

const COMPANY_HINT = {
  signature: "From their signature.",
  text: "From their email. Please check.",
  known_domain: "From their email domain, or from a colleague's signature. Please check.",
  saved_company: "From your companies, by website.",
};

type Saved = { period: string; field: string };
/** Cards shown at first, and added by "Show more". */
const PAGE = 30;

/** `kept`: what earlier checks found. It stays until Apply; without it, opening the page starts the first check. */
export function SuggestionList({ kept, saved, initial, today, timeZone }: { kept: SuggestionsResult | null; saved: Saved; initial: Saved; today: string; timeZone: string }) {
  const [period, setPeriod] = useState(saved.period);
  // Counts up with every Apply, so that the same period can be tried again.
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<SuggestionsResult | null>(kept);
  // Saving someone loads the page again, and that must not start or stop a check.
  const [opened] = useState(kept !== null);

  useEffect(() => {
    if (opened && attempt === 0) return;
    let live = true;
    loadSuggestions(period)
      .then((r) => live && setResult(r))
      .catch(() => live && setResult({ ok: false, error: "Couldn't load suggestions. Press Apply to try again." }));
    return () => {
      live = false;
    };
  }, [period, attempt, opened]);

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
      {result && !result.ok && result.notConnected ? null : <p className="text-xs text-slate-500">{result?.ok && result.checkedAt ? `Found by your checks so far, whatever the period above. Last checked ${formatDate(result.checkedAt, true, timeZone)}. ` : ""}Each Apply reads Gmail again. In a busy mailbox, Google allows about one check per minute.</p>}
      <Result key={attempt} result={result} timeZone={timeZone} />
    </div>
  );
}

function Result({ result, timeZone }: { result: SuggestionsResult | null; timeZone: string }) {
  const [saved, setSaved] = useState<Record<string, FormState>>({});
  const [skipped, setSkipped] = useState<string[]>([]);
  const [view, setView] = useState<SuggestionView>(DEFAULT_SUGGESTION_VIEW);
  const [shown, setShown] = useState(PAGE);
  // Previously shown cards stay mounted (but hidden) when filters change, so edits in their forms survive.
  const [remembered, setRemembered] = useState<string[]>([]);
  const listRef = useRef<HTMLUListElement>(null);
  const restoreRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusAfterSkip = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (focusAfterSkip.current === undefined) return;
    const target = Array.from(listRef.current?.children ?? []).find((el): el is HTMLElement =>
      el instanceof HTMLElement && !el.hidden && el.dataset.email === focusAfterSkip.current);
    (target ?? restoreRef.current ?? searchRef.current)?.focus();
    focusAfterSkip.current = undefined;
  }, [skipped]);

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
  if (result.suggestions.length === 0) {
    return (
      <div className="space-y-3">
        {more}
        <EmptyState title="No one to suggest">
          {result.checkedAt
            ? "Nobody is left from your checks of the last 90 days. Contacts, newsletters and automated senders are left out. Press Apply to read Gmail again."
            : "No real people found in this period of your Gmail who aren't already contacts. Newsletters and automated senders are skipped. Try a longer or another period."}
        </EmptyState>
      </div>
    );
  }

  const ordered = orderSuggestions(result.suggestions, view.order);
  const list = ordered.filter((s) => !skipped.includes(s.email) && matchesSuggestion(s, view));
  const visible = list.slice(0, shown);
  const visibleEmails = new Set(visible.map((s) => s.email));
  const mounted = ordered.filter((s) => visibleEmails.has(s.email) || remembered.includes(s.email));
  const savedCount = Object.keys(saved).length;
  const filtered = !!view.query.trim() || view.kind !== "all";

  const rememberVisible = () => setRemembered((previous) => [...new Set([...previous, ...visibleEmails])]);
  const changeView = (next: SuggestionView) => {
    rememberVisible();
    setView(next);
    setShown(PAGE);
  };
  const skip = (email: string) => {
    const at = list.findIndex((s) => s.email === email);
    focusAfterSkip.current = list[at + 1]?.email ?? list[at - 1]?.email ?? "";
    rememberVisible();
    setSkipped((all) => [...new Set([...all, email])]);
  };
  const markSaved = (email: string, state: FormState) => {
    setSaved((all) => ({ ...all, [email]: state }));
    setSkipped((all) => all.includes(email) ? all.filter((item) => item !== email) : all);
  };

  return (
    <div className="space-y-3">
      {more}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">Review suggestions</h2>
          <p role="status" className="text-sm text-slate-700">
            {result.suggestions.length - savedCount - skipped.length} to review · {savedCount} saved · {skipped.length} skipped
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]">
          <Field label="Search suggestions" htmlFor="suggestion-search">
            <Input id="suggestion-search" ref={searchRef} type="search" placeholder="Name, email, company or title" value={view.query} onChange={(e) => changeView({ ...view, query: e.target.value })} />
          </Field>
          <Field label="Sender type" htmlFor="suggestion-kind">
            <Select id="suggestion-kind" value={view.kind} onChange={(e) => changeView({ ...view, kind: e.target.value as SuggestionView["kind"] })}>
              <option value="all">All people</option>
              <option value="recruiter">Recruiters</option>
              <option value="potential">Possible recruiters</option>
              <option value="unknown">Other people</option>
            </Select>
          </Field>
          <Field label="Sort" htmlFor="suggestion-sort">
            <Select id="suggestion-sort" value={view.order} onChange={(e) => changeView({ ...view, order: e.target.value as SuggestionView["order"] })}>
              <option value="recent">Most recent first</option>
              <option value="recruiters">Recruiters first</option>
            </Select>
          </Field>
        </div>
        <p className="text-sm text-slate-600">Filters search the people below only. Skip hides a suggestion until you restore it. Applying a period starts a new review.</p>
        {filtered || skipped.length ? <div className="flex flex-wrap items-center gap-2">
          {filtered ? <button type="button" className={buttonClass.secondary} onClick={() => { searchRef.current?.focus(); changeView({ ...view, query: "", kind: "all" }); }}>Clear filters</button> : null}
          {skipped.length ? <button type="button" ref={restoreRef} className={buttonClass.secondary} onClick={() => { searchRef.current?.focus(); rememberVisible(); setSkipped([]); }}>Restore skipped ({skipped.length})</button> : null}
        </div> : null}
      </Card>
      <p role="status" className="text-sm font-medium text-slate-900">{list.length === 1 ? "1 suggestion" : `${list.length} suggestions`}</p>
      {list.length === 0 ? (
        <EmptyState title={filtered ? "No matching suggestions" : "No suggestions left"}>
          {filtered ? "Clear filters or try a different search." : "Restore skipped suggestions to review them again."}
        </EmptyState>
      ) : null}
      <ul ref={listRef} className="grid gap-3">
        {mounted.map((s) => (
          <li key={s.email} data-email={s.email} hidden={!visibleEmails.has(s.email)} tabIndex={-1}>
            <SuggestionCard s={s} timeZone={timeZone} saved={saved[s.email]} onSaved={(r) => markSaved(s.email, r)} onSkip={() => skip(s.email)} />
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
  const id = useId();

  if (saved) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-3 bg-green-50">
        <p role="status" className="text-sm text-green-800">✓ {saved.message}</p>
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
          <div className="min-w-0 flex-1 basis-48">
            <p className="wrap-anywhere text-sm font-medium text-slate-900">{s.email}</p>
            <p className="mt-0.5 wrap-anywhere text-xs text-slate-600">
              {s.count ? (
                <>{s.count} email{s.count === 1 ? "" : "s"} · last in this period {formatDate(s.lastAt, false, timeZone)} · “{s.lastSubject}”</>
              ) : (
                <>Found on {formatDate(s.lastAt, false, timeZone)}</>
              )}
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
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingText="Saving…">Save contact</SubmitButton>
          <SkipButton onSkip={onSkip} />
        </div>
      </ActionForm>
    </Card>
  );
}

function SkipButton({ onSkip }: { onSkip: () => void }) {
  const { pending } = useContext(FormContext);
  return <button type="button" disabled={pending} onClick={onSkip} className={buttonClass.secondary}>Skip</button>;
}
