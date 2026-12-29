"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, EmptyState, Field, Input, buttonClass, formatDate } from "@/components/ui";
import type { Suggestion } from "@/lib/recruiters";
import type { FormState } from "@/lib/validation";
import { loadSuggestions, saveSuggestedContact, type SuggestionsResult } from "../../gmail-actions";

const COMPANY_HINT = {
  signature: "From their signature.",
  text: "From their email. Please check.",
  known_domain: "From their email address.",
  saved_company: "From your companies, by website.",
};

export function SuggestionList() {
  const [result, setResult] = useState<SuggestionsResult | null>(null);

  useEffect(() => {
    let live = true;
    loadSuggestions()
      .then((r) => live && setResult(r))
      .catch(() => live && setResult({ ok: false, error: "Couldn't load suggestions. Refresh to try again." }));
    return () => {
      live = false;
    };
  }, []);

  if (!result) {
    return <p className="animate-pulse text-sm text-slate-500">Reading the last 90 days of your Gmail… this takes a few seconds.</p>;
  }
  if (!result.ok) {
    return (
      <EmptyState title={result.notConnected ? "No suggestions" : "Suggestions could not be loaded"}>
        {result.error}{" "}
        {result.notConnected ? (
          <Link href="/app/settings" className="text-indigo-600 hover:underline">
            Go to Profile
          </Link>
        ) : null}
      </EmptyState>
    );
  }
  if (result.suggestions.length === 0) {
    return (
      <EmptyState title="No one to suggest">
        No real people found in the last 90 days of this Gmail who aren&apos;t already contacts. Newsletters and
        automated senders are skipped.
      </EmptyState>
    );
  }
  return (
    <ul className="space-y-3">
      {result.suggestions.map((s) => (
        <li key={s.email}>
          <SuggestionCard s={s} />
        </li>
      ))}
    </ul>
  );
}

function SuggestionCard({ s }: { s: Suggestion }) {
  const [saved, setSaved] = useState<FormState>();
  const save = async (state: FormState, formData: FormData) => {
    const result = await saveSuggestedContact(state, formData);
    if (result.ok) setSaved(result);
    return result;
  };
  const [hidden, setHidden] = useState(false);
  const id = s.email.replace(/[^a-z0-9]/gi, "-");

  if (hidden) return null;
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
              {s.count} email{s.count === 1 ? "" : "s"} · last {formatDate(s.lastAt)} · “{s.lastSubject}”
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
          <button type="button" onClick={() => setHidden(true)} className={buttonClass.secondary}>
            Skip
          </button>
        </div>
      </ActionForm>
    </Card>
  );
}
