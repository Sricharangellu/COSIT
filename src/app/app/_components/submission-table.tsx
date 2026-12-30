"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Field, Input, Select, buttonClass, cn, formatDate, type BadgeTone } from "@/components/ui";
import { BULK_STAGES, BULK_WORDS, nameOf, namesOf, type BulkStage } from "@/lib/bulk";
import { EMPLOYMENT_TYPE_LABEL, formatRate, RTR_LABEL, WORK_MODE_LABEL } from "@/lib/domain";
import { listHref, nextSort, visibleColumns, writeList, type ListState } from "@/lib/filters";
import { addDays } from "@/lib/job-search";
import { OVER, SUBMISSION_LIST, type SubmissionRow as TableRow } from "@/lib/list-defs";
import { STAGE_LABEL, type Stage } from "@/lib/stages";
import { ordinal } from "@/lib/submission-rules";
import type { FormState } from "@/lib/validation";
import { bulkFollowUp, bulkMove, type BulkState } from "../submissions/bulk-actions";
import { ExportLink, useList } from "./list-nav";

type Days = { today: string; timeZone: string };

const STAGE_TONE: Record<Stage, BadgeTone> = {
  new: "slate", vendor_contacted: "blue", rtr_pending: "amber", rtr_signed: "indigo", submitted: "blue", interview: "indigo", offer: "amber", hired: "green", rejected: "red", withdrawn: "slate",
};
const PATH = "/app/submissions";
const day = (value: string) => formatDate(value, false, "UTC"); // a day has no time zone
const via = (r: TableRow) => (r.vendor_id ? (r.vendor_name ?? "a vendor") : "Direct application");
const isOver = (r: TableRow) => OVER.includes(r.pipeline_stage);

function StageLabel({ row }: { row: TableRow }) {
  return <Badge tone={row.status === "screening" ? "indigo" : STAGE_TONE[row.pipeline_stage]}>{row.status === "screening" ? "Submitted: screening" : STAGE_LABEL[row.pipeline_stage]}</Badge>;
}

/** "Exception: 2nd submission". The first one has no mark. */
function Mark({ row }: { row: TableRow }) {
  const numbered = (row.submission_number ?? 1) > 1 ? `${ordinal(row.submission_number!)} submission` : null;
  if (row.duplicate_reason) return <Badge tone="amber">{numbered ? `Exception: ${numbered}` : "Exception"}</Badge>;
  return numbered ? <Badge>{numbered}</Badge> : null;
}

/** Words next to a date that needs something. Nothing once the submission is over. */
function FollowUpAlert({ row, today }: { row: TableRow; today: string }) {
  if (!row.follow_up_on || isOver(row) || row.follow_up_on > today) return null;
  return row.follow_up_on < today ? <Badge tone="red">Overdue</Badge> : <Badge tone="amber">Today</Badge>;
}
function RtrAlert({ row, today }: { row: TableRow; today: string }) {
  if (row.rtr !== "signed" || !row.rtr_expires_on || isOver(row) || row.rtr_expires_on > addDays(today, 7)) return null;
  return row.rtr_expires_on < today ? <Badge tone="red">Expired</Badge> : <Badge tone="amber">Expires soon</Badge>;
}
const until = (r: TableRow) => (r.rtr_expires_on ? `, until ${day(r.rtr_expires_on)}` : "");

/** What stands in each column. The keys are those of SUBMISSION_LIST. */
const CELLS: Record<string, (r: TableRow, days: Days) => ReactNode> = {
  company: (r) => r.company_name,
  vendor: (r) => <><span className="line-clamp-2">{via(r)}</span> <Mark row={r} /></>,
  recruiter: (r) => r.recruiter_name,
  rate: (r) => (r.rate === null ? null : <span className="whitespace-nowrap">{formatRate(r.rate, r.rate_unit)}</span>),
  stage: (r) => <span className="whitespace-nowrap"><StageLabel row={r} /></span>,
  rtr: (r, { today }) => <>{RTR_LABEL[r.rtr]}{r.rtr_expires_on ? <>, <span className="whitespace-nowrap">until {day(r.rtr_expires_on)}</span></> : null} <RtrAlert row={r} today={today} /></>,
  submitted: (r, { timeZone }) => r.submitted_at && <span className="whitespace-nowrap">{formatDate(r.submitted_at, false, timeZone)}</span>,
  follow_up: (r, { today }) => r.follow_up_on && <><span className="whitespace-nowrap">{day(r.follow_up_on)}</span> <FollowUpAlert row={r} today={today} /></>,
  last_activity: (r, { timeZone }) => <span className="whitespace-nowrap">{formatDate(r.last_activity_at, false, timeZone)}</span>,
  location: (r) => r.location,
  work_mode: (r) => r.work_mode && WORK_MODE_LABEL[r.work_mode],
  type: (r) => r.employment_type && EMPLOYMENT_TYPE_LABEL[r.employment_type],
  reference: (r) => r.reference_id,
  source: (r) => r.source,
  next_step: (r) => r.next_step,
  added: (r, { timeZone }) => <span className="whitespace-nowrap">{formatDate(r.created_at, false, timeZone)}</span>,
};

const WARNS = ["vendor", "rtr", "follow_up"];

function RowActions({ row }: { row: TableRow }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* The board's control "Move" goes here, once for the table and the phone list: <StageMenu ... /> named "Move {title} via {vendor}". */}
      <Link href={`/app/jobs/${row.job_id}`} aria-label={`Open job ${row.job_title}`} className="text-sm whitespace-nowrap text-indigo-700 underline-offset-2 hover:underline">
        Open job
      </Link>
    </div>
  );
}

const wide = "(width >= 48rem)";
function useWide() {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(wide);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => window.matchMedia(wide).matches,
    () => true,
  );
}

/** The submissions of one page as a table, or as a list on a phone, with what can be done to several at once. */
export function SubmissionTable(props: { rows: TableRow[]; state: ListState } & Days) {
  // Other filters, sorting or another page: nothing is selected any more. Other columns change nothing.
  return <Selectable key={writeList(SUBMISSION_LIST, { ...props.state, columns: null })} {...props} />;
}

function Selectable({ rows, state, today, timeZone }: { rows: TableRow[]; state: ListState } & Days) {
  const { go, pending } = useList();
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<BulkState | null>(null);
  const resultBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) resultBox.current?.focus();
  }, [result]);
  const isWide = useWide();
  const days = { today, timeZone };
  const selected = rows.filter((r) => ids.has(r.id));
  const back = encodeURIComponent(listHref(PATH, SUBMISSION_LIST, state));
  const href = (r: TableRow) => `${PATH}/${r.id}?from=${back}`;
  const select = (r: TableRow, on: boolean) => {
    setResult(null);
    setIds(new Set(on ? [...selected.map((s) => s.id), r.id] : selected.map((s) => s.id).filter((id) => id !== r.id)));
  };
  const box = (r: TableRow) => (
    <input type="checkbox" className="size-4" aria-label={`Select ${nameOf(r)}`} checked={ids.has(r.id)} disabled={pending} onChange={(e) => select(r, e.target.checked)} />
  );
  const bar = selected.length ? (
    <BulkBar
      rows={selected}
      state={state}
      clear={() => setIds(new Set())}
      done={(r) => {
        setResult(r);
        setIds(new Set(r.failed));
      }}
    />
  ) : null;
  const columns = visibleColumns(SUBMISSION_LIST, state).filter((c) => !c.fixed);
  const sorted = state.sort.replace(/^-/, "");
  const heading = (key: string, label: string) => {
    const on = sorted === key;
    const down = state.sort.startsWith("-");
    return (
      <button
        type="button"
        onClick={() => go(listHref(PATH, SUBMISSION_LIST, { ...state, sort: nextSort(SUBMISSION_LIST, state, key), page: 1 }))}
        className="inline-flex min-h-6 items-center gap-1 rounded-sm font-medium whitespace-nowrap hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        {label}
        <span aria-hidden className={on ? "" : "text-slate-400"}>{on ? (down ? "↓" : "↑") : "↕"}</span>
      </button>
    );
  };
  const sortState = (key: string) => (sorted === key ? (state.sort.startsWith("-") ? "descending" : "ascending") : undefined);

  return (
    <div className="space-y-3">
      <div ref={resultBox} tabIndex={-1} role="status" className="rounded-md text-sm focus:outline-2 focus:outline-offset-4 focus:outline-indigo-600">
        {result?.message ? (
          <>
            <p className={result.message.startsWith("Nothing") ? "text-red-700" : "text-green-700"}>{result.message}</p>
            {result.skipped?.length ? (
              <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-700">
                {result.skipped.map((s, i) => <li key={i} className="wrap-anywhere">{s}</li>)}
              </ul>
            ) : null}
          </>
        ) : null}
      </div>
      {isWide ? bar : null}

      <div className="hidden overflow-x-auto rounded-lg bg-white shadow-sm ring-1 ring-slate-200 md:block" tabIndex={0} role="region" aria-label="Table of submissions">
        <table className="min-w-full text-left text-sm">
          <caption className="sr-only">Submissions</caption>
          <thead className="border-b border-slate-200 text-xs text-slate-600">
            <tr>
              <th scope="col" className="w-0 py-2 pr-1 pl-4">
                <input
                  type="checkbox"
                  className="size-4 align-middle"
                  aria-label="Select all on this page"
                  disabled={pending}
                  checked={selected.length === rows.length}
                  ref={(el) => {
                    if (el) el.indeterminate = selected.length > 0 && selected.length < rows.length;
                  }}
                  onChange={(e) => {
                    setResult(null);
                    setIds(new Set(e.target.checked ? rows.map((r) => r.id) : []));
                  }}
                />
              </th>
              <th scope="col" aria-sort={sortState("title")} className="px-3 py-2">{heading("title", "Job title")}</th>
              {columns.map((c) => (
                <th key={c.key} scope="col" aria-sort={sortState(c.key)} className="px-3 py-2">
                  {heading(c.key, c.label)}
                </th>
              ))}
              <th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id} className={cn("align-top", ids.has(r.id) && "bg-indigo-50/50")}>
                <td className="py-3 pr-1 pl-4">{box(r)}</td>
                <th scope="row" className="max-w-72 min-w-40 px-3 py-2.5 font-medium">
                  <Link href={href(r)} prefetch={false} className="line-clamp-2 wrap-anywhere text-indigo-700 underline-offset-2 hover:underline">
                    {r.job_title}
                  </Link>
                </th>
                {columns.map((c) => (
                  <td key={c.key} className="px-3 py-2.5 text-slate-700">
                    {/* Long texts are cut. A warning never is. */}
                    <div className={cn("max-w-56 min-w-20 wrap-break-word", !WARNS.includes(c.key) && "line-clamp-3")}>{CELLS[c.key]!(r, days) || <span className="text-slate-500">—</span>}</div>
                  </td>
                ))}
                <td className="px-3 py-2.5"><RowActions row={r} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-2 md:hidden" aria-label="Submissions">
        {rows.map((r) => (
          <li key={r.id} className={cn("flex gap-3 rounded-lg bg-white p-3 text-sm shadow-sm ring-1 ring-slate-200", ids.has(r.id) && "ring-indigo-400")}>
            <span className="pt-0.5">{box(r)}</span>
            <div className="min-w-0 flex-1 space-y-1 text-slate-700">
              <Link href={href(r)} prefetch={false} className="line-clamp-2 font-medium wrap-anywhere text-indigo-700">
                {r.job_title}
              </Link>
              {r.company_name ? <p className="line-clamp-2 wrap-anywhere">{r.company_name}</p> : null}
              <p className="wrap-anywhere">
                {[r.vendor_id ? `via ${via(r)}` : via(r), r.recruiter_name].filter(Boolean).join(" · ")}
              </p>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <StageLabel row={r} />
                <Mark row={r} />
                {r.rate === null ? null : <span>{formatRate(r.rate, r.rate_unit)}</span>}
              </p>
              <p>RTR {RTR_LABEL[r.rtr].toLowerCase()}{until(r)} <RtrAlert row={r} today={today} /></p>
              {r.submitted_at || r.follow_up_on ? (
                <p>
                  {[r.submitted_at && `Submitted ${formatDate(r.submitted_at, false, timeZone)}`, r.follow_up_on && `Follow up ${day(r.follow_up_on)}`].filter(Boolean).join(" · ")} <FollowUpAlert row={r} today={today} />
                </p>
              ) : null}
              <RowActions row={r} />
            </div>
          </li>
        ))}
      </ul>
      {isWide ? null : bar}
    </div>
  );
}

type Step = "choose" | "stage" | "day" | BulkStage;

function BulkBar({ rows, state, clear, done }: { rows: TableRow[]; state: ListState; clear: () => void; done: (result: BulkState) => void }) {
  const [step, setStep] = useState<Step>("choose");
  const [stage, setStage] = useState<BulkStage>("vendor_contacted");
  const n = rows.length;
  const items = rows.map((r) => <input key={r.id} type="hidden" name="item" value={`${r.id}:${r.pipeline_stage}`} />);
  const run = (action: (s: FormState, f: FormData) => Promise<BulkState>) => async (s: FormState, f: FormData) => {
    const result = await action(s, f);
    if (result.ok) {
      setStep("choose");
      done(result);
    }
    return result;
  };
  const cancel = (
    <button type="button" onClick={() => setStep("choose")} className={buttonClass.secondary}>
      Cancel
    </button>
  );
  const address = new URLSearchParams({ ids: rows.map((r) => r.id).join(","), sort: state.sort, ...(state.columns ? { columns: state.columns.join(",") } : {}) });
  const question = step !== "choose" && step !== "stage" && step !== "day" ? BULK_WORDS[step] : null;
  return (
    <div role="region" aria-label="Selected submissions" className="space-y-3 rounded-lg bg-indigo-50 p-3 text-sm text-slate-800 ring-1 ring-indigo-200 ring-inset">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-2 font-medium">{n} selected</p>
        <button type="button" aria-expanded={step === "stage" || Boolean(question)} onClick={() => setStep(step === "stage" ? "choose" : "stage")} className={buttonClass.secondary}>Change status</button>
        <button type="button" aria-expanded={step === "day"} onClick={() => setStep(step === "day" ? "choose" : "day")} className={buttonClass.secondary}>Set follow-up date</button>
        <ExportLink href={`${PATH}/export?${address}`} label="Export selected" />
        <button type="button" onClick={clear} className={buttonClass.ghost}>Clear selection</button>
      </div>
      {step === "stage" ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            setStep(stage);
          }}
        >
          <div className="flex flex-wrap items-end gap-2">
            <Field label="New status" htmlFor="bulk-stage">
              <Select id="bulk-stage" value={stage} autoFocus onChange={(e) => setStage(e.target.value as BulkStage)}>
                {BULK_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
              </Select>
            </Field>
            <button type="submit" className={buttonClass.secondary}>Continue</button>
            {cancel}
          </div>
          <p className="text-slate-600">Other statuses need a date or a decision for each submission, so move those one by one.</p>
        </form>
      ) : null}
      {question ? (
        <ActionForm key={step} action={run(bulkMove)} resetOnSuccess={false} className="space-y-2">
          {items}
          <input type="hidden" name="stage" value={step} />
          <p role="alert" className="wrap-anywhere">
            <strong className="font-medium">{question.ask(n)}</strong> {namesOf(rows)}. {question.note}
          </p>
          <div className="flex flex-wrap gap-2">
            <SubmitButton variant={step === "rejected" || step === "withdrawn" ? "danger" : "primary"}>{question.button(n)}</SubmitButton>
            <button type="button" autoFocus onClick={() => setStep("choose")} className={buttonClass.secondary}>Cancel</button>
          </div>
        </ActionForm>
      ) : null}
      {step === "day" ? (
        <ActionForm action={run(bulkFollowUp)} resetOnSuccess={false} className="space-y-2">
          {items}
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Follow up on" htmlFor="bulk-day">
              <Input id="bulk-day" name="day" type="date" required autoFocus />
            </Field>
            <SubmitButton>{`Set for ${n} submission${n === 1 ? "" : "s"}`}</SubmitButton>
            {cancel}
          </div>
          <p className="wrap-anywhere text-slate-600">{namesOf(rows)}</p>
        </ActionForm>
      ) : null}
    </div>
  );
}
