"use client";

import Link from "next/link";
import { startTransition, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { unstable_rethrow } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardTitle, Field, Input, Textarea, buttonClass } from "@/components/ui";
import type { Company } from "@/lib/types";
import { createJob } from "../../job-actions";
import { JobFields } from "../../_components/job-fields";
import { readLink, readText, type Reading, type Unread } from "./capture-actions";

type Draft = Reading["draft"];
type Checking = { draft: Draft; reading?: Reading };

const never = () => () => {};
const outline = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600";

/** Adding a job in two steps: name the posting, then check the form. Only "Save job" stores anything. */
export function AddJob({ companies, byHand }: { companies: Pick<Company, "id" | "name" | "kind">[]; byHand: boolean }) {
  const [checking, setChecking] = useState<Checking | null>(byHand ? { draft: {} } : null);
  const [moved, setMoved] = useState(false); // the page opens without taking the focus
  const go = (next: Checking | null) => {
    setMoved(true);
    setChecking(next);
  };
  return checking ? <Check {...checking} companies={companies} moved={moved} startOver={() => go(null)} /> : <Start moved={moved} next={go} />;
}

function Start({ moved, next }: { moved: boolean; next: (checking: Checking) => void }) {
  const link = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const run = useRef(0); // which reading still counts
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Unread | null>(null);
  // Before the scripts have loaded the browser would send the form by itself, and lose what is typed.
  const ready = useSyncExternalStore(never, () => true, () => false);

  useEffect(() => {
    if (moved) link.current?.focus();
  }, [moved]);
  useEffect(() => {
    if (problem) (problem.field === "link" ? link : text).current?.focus();
  }, [problem]);
  useEffect(() => () => void (run.current += 1), []);

  const typed = (): Draft => {
    const source_url = link.current?.value.trim();
    return source_url ? { source_url } : {};
  };
  const read = () => {
    if (busy) return;
    const { source_url } = typed();
    const pasted = text.current?.value ?? "";
    setProblem(null);
    if (!source_url && !pasted.trim()) return setProblem({ error: "Add a link or paste the text.", field: "link" });
    const mine = ++run.current;
    setBusy(true);
    startTransition(async () => {
      let answer: Reading | Unread;
      try {
        answer = pasted.trim() ? await readText(pasted) : await readLink(source_url!);
      } catch (e) {
        unstable_rethrow(e); // signed out meanwhile
        answer = { error: `We couldn't reach COSIT. ${pasted.trim() ? "Your text is still here. Try again." : "Try again, or paste the text."}`, field: "text" };
      }
      if (mine !== run.current) return;
      startTransition(() => {
        setBusy(false);
        if ("error" in answer) setProblem(answer);
        // The link stays when the text was read, or when the page's own address cannot be stored.
        else next({ draft: { ...typed(), ...answer.draft }, reading: answer });
      });
    });
  };
  const cancel = () => {
    run.current += 1;
    setBusy(false);
    link.current?.focus();
  };

  return (
    <Card>
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          read();
        }}
        onInput={() => setProblem(null)}
      >
        {/* Without names, so that the browser itself never puts them into an address. */}
        <Field label="Link to the posting" htmlFor="capture-link">
          <Input
            ref={link}
            id="capture-link"
            type="url"
            placeholder="https://"
            autoComplete="off"
            aria-invalid={problem?.field === "link" || undefined}
            aria-describedby={problem?.field === "link" ? "capture-problem" : undefined}
          />
        </Field>
        <p className="text-sm text-slate-600">or</p>
        <Field label="Paste the text of the posting" htmlFor="capture-text" hint="With both, the text is read and the link is kept.">
          <Textarea ref={text} id="capture-text" rows={8} aria-describedby={problem?.field === "text" ? "capture-problem" : undefined} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={!ready} aria-disabled={busy} className={`${buttonClass.primary} ${busy ? "opacity-60" : ""}`}>
            {busy ? "Reading…" : "Read the posting"}
          </button>
          {busy ? (
            <button type="button" onClick={cancel} className={`${buttonClass.secondary} ${outline}`}>
              Cancel
            </button>
          ) : null}
        </div>
        <p role="status" className="text-sm text-slate-600">
          {busy ? "Reading the posting. This can take up to 10 seconds." : ""}
        </p>
        {problem ? (
          <p role="alert" id="capture-problem" className="text-sm text-red-700">
            {problem.error}
          </p>
        ) : null}
      </form>
      <p className="mt-4 text-sm">
        <Link
          href="/app/jobs/new?by=hand"
          className={`text-indigo-600 underline ${outline}`}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            // Whatever was typed here goes along.
            const description = text.current?.value.trim();
            next({ draft: { ...typed(), ...(description ? { description } : {}) } });
          }}
        >
          Fill in the form yourself
        </Link>
      </p>
    </Card>
  );
}

function Check({ draft, reading, companies, moved, startOver }: Checking & { companies: Pick<Company, "id" | "name" | "kind">[]; moved: boolean; startOver: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<boolean>(); // undefined until the first click
  useEffect(() => {
    if (moved) heading.current?.focus();
  }, [moved]);

  const hint = (field: string) => {
    if (!reading || edited.has(field)) return undefined;
    if (reading.draft[field as keyof Draft] !== undefined) return "From the posting";
    return (reading.missing as string[]).includes(field) ? "Not found in the posting" : undefined;
  };
  const note = (e: React.SyntheticEvent) => {
    const name = (e.target as HTMLInputElement).name;
    if (reading && name && !edited.has(name)) setEdited(new Set(edited).add(name));
  };
  return (
    <Card>
      <CardTitle>
        <span ref={heading} tabIndex={-1} className="outline-none">
          Check the job
        </span>
      </CardTitle>
      <div className="mb-4 space-y-1 text-sm text-slate-700">
        <p>{reading ? "Nothing is saved yet. Check what we read, then save." : "Nothing is saved yet. Only the title is required. You can add the rest later."}</p>
        {reading ? (
          <p>
            {reading.found.length ? `Found: ${reading.found.join(", ")}.` : "Found: nothing."}
            {reading.notFound.length ? ` Not found: ${reading.notFound.join(", ")}.` : ""}
          </p>
        ) : null}
      </div>
      <ActionForm action={createJob} resetOnSuccess={false}>
        <div className="space-y-4" onInput={note} onChange={note}>
          <JobFields value={draft} companies={companies} hint={hint} />
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton>Save job</SubmitButton>
            {asking ? (
              <>
                <span role="alert" className="text-sm text-slate-700">
                  Start over? What you see here is lost.
                </span>
                <button type="button" onClick={startOver} className={buttonClass.danger}>
                  Start over
                </button>
                <button type="button" autoFocus onClick={() => setAsking(false)} className={buttonClass.ghost}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" autoFocus={asking === false} onClick={() => setAsking(true)} className={buttonClass.ghost}>
                Start over
              </button>
            )}
          </div>
        </div>
      </ActionForm>
    </Card>
  );
}
