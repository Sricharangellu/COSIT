"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { Input, Select, buttonClass, cn } from "@/components/ui";
import { FIRST_DAY } from "@/lib/activity-period";
import { choiceKey, choicesShown, dateNeeds, emptyEntry, entriesOf, filtersOf, KEEP, NUMBER_RULES, numbersNeeded, textNeeded, type Entries, type Entry } from "@/lib/filter-form";
import { chipsOf, cleared, dateRules, listHref, TEXT_RULES, writeList, type Field, type ListState } from "@/lib/filters";
import { LISTS, type ListName } from "@/lib/list-defs";
import type { Choice } from "./list-data";
import { COUNT_ID, FILTER_BUTTON_ID, useList } from "./list-nav";

type Choices = Record<string, Choice[]>;
const PANEL_ID = "filter-panel";
/** Lists longer than this get a field to find something in them. */
const FIND_FROM = 9;

/** Opens and closes the panel. `count`: the filters in use. */
export function FilterButton({ count }: { count: number }) {
  const { open, setOpen } = useList();
  return (
    <button type="button" id={FILTER_BUTTON_ID} aria-expanded={open} aria-controls={PANEL_ID} onClick={() => setOpen(!open)} className={buttonClass.secondary}>
      Filters{count ? ` (${count})` : ""}
    </button>
  );
}

/**
 * All fields of a list. Nothing changes before "Apply". `choices`: from loadChoices(), for the lists that are not fixed. `path`: the page
 * it filters, which can be another than the table, such as the board.
 */
export function FilterPanel({ list, path, state, choices }: { list: ListName; path: string; state: ListState; choices: Choices }) {
  const { open } = useList();
  return (
    <div id={PANEL_ID} hidden={!open}>
      {/* Starts again from the address when its filters change, for example by removing a chip. */}
      <PanelForm key={writeList(LISTS[list], { filters: state.filters })} list={list} path={path} state={state} choices={choices} />
    </div>
  );
}

function PanelForm({ list, path, state, choices }: { list: ListName; path: string; state: ListState; choices: Choices }) {
  const def = LISTS[list];
  const { go, pending, setOpen } = useList();
  const [entries, setEntries] = useState<Entries>(() => entriesOf(def, state.filters));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const change = (key: string, entry: Partial<Entry>) => {
    setEntries((all) => ({ ...all, [key]: { ...all[key]!, ...entry } }));
    setErrors((now) => Object.fromEntries(Object.entries(now).filter(([k]) => k !== key)));
  };
  // What the page has its own control for stays as it is.
  const fields = def.fields.filter((f) => !f.outside);
  const groups = [...new Set(fields.map((f) => f.group))];
  const units = new Set(def.fields.map((f) => f.unit));

  const apply = () => {
    const result = filtersOf(def, entries);
    if (result.errors) {
      setErrors(result.errors);
      const first = def.fields.find((f) => result.errors[f.key])!;
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(`[data-field="${first.key}"] :is([aria-invalid], select, input)`)?.focus());
      return;
    }
    // On a phone the panel would cover what was found.
    if (window.matchMedia("(width < 48rem)").matches) setOpen(false);
    go(listHref(path, def, { ...state, filters: result.filters, page: 1 }), { focus: COUNT_ID });
  };

  return (
    <form
      ref={form}
      noValidate
      aria-label="Filters"
      className="space-y-5 rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <p className="text-sm text-slate-600">
        A {def.noun[0]} must match every field you fill in. Within one list, any ticked choice is enough.
      </p>
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        {groups.map((group) => (
          <fieldset key={group} className="min-w-0 space-y-4 border-t border-slate-200 pt-3">
            <legend className="pr-3 text-sm font-semibold text-slate-900">{group}</legend>
            {fields.filter((f) => f.group === group && !units.has(f.key)).map((f) => (
              <FieldRow
                key={f.key}
                field={f}
                entry={entries[f.key] ?? emptyEntry(f)}
                error={errors[f.key]}
                choices={f.options ? [...f.options.map((o) => ({ value: choiceKey(o.value), label: o.label })), ...(f.none ? [{ value: "none", label: f.none }] : [])] : (choices[f.key] ?? [])}
                kept={() => chipsOf(def, { ...state, filters: entries[f.key]!.kept }, new Map())[0]?.label.replace(`${f.label}: `, "") ?? ""}
                onChange={(entry) => change(f.key, entry)}
                unit={
                  f.unit ? (
                    <UnitSelect
                      field={def.fields.find((x) => x.key === f.unit)!}
                      entry={entries[f.unit]!}
                      needed={numbersNeeded(entries[f.key]!.rule) > 0}
                      onChange={(entry) => change(f.unit!, entry)}
                    />
                  ) : null
                }
                onRule={(rule) => {
                  // An amount never goes without its unit.
                  if (f.unit && numbersNeeded(rule) && entries[f.unit]!.picked.length !== 1) change(f.unit, { rule: "in", picked: ["hourly"], kept: [] });
                }}
              />
            ))}
          </fieldset>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={buttonClass.primary}>
          {pending ? "Loading…" : "Apply"}
        </button>
        <button
          type="button"
          disabled={pending}
          className={buttonClass.secondary}
          onClick={() => {
            setErrors({});
            const empty = cleared(state, def);
            setEntries(entriesOf(def, empty.filters));
            if (state.filters.length > empty.filters.length || state.q) go(listHref(path, def, empty), { focus: FILTER_BUTTON_ID });
          }}
        >
          Clear all
        </button>
      </div>
    </form>
  );
}

type RowProps = { field: Field; entry: Entry; error?: string; choices: Choice[]; kept: () => string; onChange: (entry: Partial<Entry>) => void; unit?: ReactNode; onRule?: (rule: string) => void };

function FieldRow({ field, entry, error, choices, kept, onChange, unit, onRule }: RowProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const invalid = error ? { "aria-invalid": true, "aria-describedby": errorId } : {};
  const message = error ? (
    <p id={errorId} role="alert" className="mt-1 text-xs text-red-700">
      {error}
    </p>
  ) : null;
  if (field.type === "choice") {
    return <ChoiceField field={field} entry={entry} choices={choices} kept={kept} onChange={onChange} error={message} />;
  }

  const rules: { value: string; label: string }[] =
    field.type === "text" ? TEXT_RULES
    : field.type === "number" ? [{ value: "", label: "Any" }, ...NUMBER_RULES]
    : field.type === "flag" ? [{ value: "", label: "Any" }, { value: "yes", label: "Yes" }, { value: "no", label: "No" }]
    : [{ value: "", label: "Any" }, ...dateRules(field)];
  const days = field.type === "date" || field.type === "time";
  const inputs = field.type === "text" ? (textNeeded(entry.rule) ? 1 : 0) : field.type === "number" ? numbersNeeded(entry.rule) : days ? { day: 1, days: 2, text: 0 }[dateNeeds(field, entry.rule) ?? "text"] : 0;
  const one = (key: "first" | "second", label: string) => (
    <Input
      aria-label={label}
      {...(days ? { type: "date", min: FIRST_DAY, max: "2099-12-31" } : field.type === "number" ? { inputMode: "decimal" as const, maxLength: 14 } : { maxLength: 100 })}
      value={entry[key]}
      onChange={(e) => onChange({ [key]: e.target.value })}
      {...invalid}
      className={cn("flex-1 basis-0", days ? "min-w-36" : "min-w-24")}
    />
  );
  return (
    <div data-field={field.key} className={cn("min-w-0", error && "[&_:is(input,select)]:ring-red-500")}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">
        {field.label}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          id={id}
          value={entry.rule}
          onChange={(e) => {
            onChange({ rule: e.target.value, kept: [] });
            onRule?.(e.target.value);
          }}
          className={inputs || unit ? "min-w-36 flex-1 basis-0" : ""}
        >
          {entry.rule === KEEP ? <option value={KEEP}>{kept()}</option> : null}
          {entry.rule === KEEP && field.type === "text" ? <option value="has">contains</option> : null}
          {rules.filter((r) => !(entry.rule === KEEP && r.value === "has")).map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
        {inputs ? one("first", inputs === 2 ? `${field.label}: ${days ? "first day" : "lowest"}` : `${field.label}: ${days ? "day" : field.type === "number" ? "amount" : "text"}`) : null}
        {inputs === 2 ? <span className="text-sm text-slate-600">to</span> : null}
        {inputs === 2 ? one("second", `${field.label}: ${days ? "last day" : "highest"}`) : null}
        {unit}
      </div>
      {message}
    </div>
  );
}

function UnitSelect({ field, entry, needed, onChange }: { field: Field; entry: Entry; needed: boolean; onChange: (entry: Partial<Entry>) => void }) {
  const one = entry.rule === "in" && entry.picked.length === 1 ? entry.picked[0]! : "";
  return (
    <div className="w-32 shrink-0">
      <Select aria-label={field.label} value={one} onChange={(e) => onChange({ rule: "in", picked: e.target.value ? [e.target.value] : [], kept: [] })}>
        {needed && one ? null : <option value="">{entry.picked.length ? "As in the filter" : "Any type"}</option>}
        {field.options!.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

function ChoiceField({ field, entry, choices, kept, onChange, error }: { field: Field; entry: Entry; choices: Choice[]; kept: () => string; onChange: (entry: Partial<Entry>) => void; error: ReactNode }) {
  const id = useId();
  const [find, setFind] = useState("");
  // The lists that are not fixed can hold thousands of names.
  const { shown, more } = field.options ? { shown: choices, more: 0 } : choicesShown(choices, entry.picked, find);
  return (
    <div data-field={field.key} role="group" aria-labelledby={id} className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span id={id} className="text-sm font-medium text-slate-700">
          {field.label}
          {entry.picked.length ? <span className="font-normal text-slate-600"> ({entry.picked.length})</span> : null}
        </span>
        <div className="w-32 shrink-0">
          <Select aria-label={`${field.label}: rule`} value={entry.rule === "out" ? "out" : "in"} onChange={(e) => onChange({ rule: e.target.value, kept: [] })} className="py-1">
            <option value="in">is one of</option>
            <option value="out">is none of</option>
          </Select>
        </div>
      </div>
      {entry.rule === KEEP ? <p className="mb-1 text-sm text-slate-600">Now: {kept()}. A choice here replaces it.</p> : null}
      {!field.options && choices.length >= FIND_FROM ? (
        <Input type="search" aria-label={`Find in ${field.label}`} placeholder="Find" value={find} maxLength={100} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} className="mb-1" />
      ) : null}
      {choices.length ? (
        <div className={cn("rounded-md p-1 ring-1 ring-slate-200 ring-inset", !field.options && "max-h-48 overflow-y-auto")}>
          {shown.map((c) => (
            <label key={c.value} className="flex min-h-7 items-center gap-2 rounded px-1 text-sm text-slate-700 hover:bg-slate-50">
              <input
                type="checkbox"
                className="size-4 shrink-0"
                checked={entry.picked.includes(c.value)}
                onChange={(e) =>
                  onChange({ rule: entry.rule === KEEP ? "in" : entry.rule, kept: [], picked: e.target.checked ? [...entry.picked, c.value] : entry.picked.filter((p) => p !== c.value) })
                }
              />
              <span className="min-w-0 wrap-anywhere">{c.label}</span>
            </label>
          ))}
          {shown.length ? null : <p className="px-1 py-1.5 text-sm text-slate-600">Nothing matches.</p>}
          {more ? <p className="px-1 py-1.5 text-sm text-slate-600">{more.toLocaleString("en-US")} more. Type in Find to see them.</p> : null}
        </div>
      ) : (
        <p className="text-sm text-slate-600">Nothing recorded yet.</p>
      )}
      {error}
    </div>
  );
}
