"use client";

import { useState, type ReactNode } from "react";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Badge, Details, Field, Input, Select, buttonClass } from "@/components/ui";
import type { ListPage } from "@/lib/filters";
import type { FormState } from "@/lib/validation";
import { MAX_VIEW_NAME, READY_VIEWS, type OwnView, type View } from "@/lib/views";
import { deleteView, renameView, replaceView, saveView, setDefaultView, type ViewState } from "../view-actions";
import { useList } from "./list-nav";

const SELECT_ID = "view";
/** What to press in the menu to see the view that opens first. */
const MENU: Record<ListPage, string | null> = { submissions: null, jobs: "Jobs", companies: "Vendors", contacts: "Recruiters" };

/**
 * Chooses, saves and manages views. `path` is the page they open on: the table and the board share theirs. `view` and `changed` come from
 * openList(), `query` is viewQuery() of what is shown now. `note`: what the person sees that a view does not hold. `children`: what stands in
 * the same row.
 */
export function ViewBar({ page, path, view, changed, own, query, note, children }: { page: ListPage; path: string; view: View; changed: boolean; own: OwnView[]; query: string; note?: string; children?: ReactNode }) {
  const { go, pending } = useList();
  const [choice, setChoice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState("");
  const mine = own.find((v) => v.id === view.id);
  const open = (id: string) => {
    setChoice(null);
    go(`${path}?view=${id}`, { focus: SELECT_ID });
  };
  const save = async (state: FormState, formData: FormData): Promise<ViewState> => {
    const result: ViewState = await saveView(state, formData);
    if (result.ok && result.view) {
      setSaid(result.message ?? "");
      setSaving(false);
      open(result.view);
    }
    return result;
  };
  const remove = (id: string) => async (state: FormState, formData: FormData) => {
    const result = await deleteView(state, formData);
    if (result.ok) {
      setSaid("View deleted.");
      if (id === view.id) open("all");
    }
    return result;
  };
  const update = async (state: FormState, formData: FormData) => {
    const result = await replaceView(state, formData);
    if (result.ok) {
      setSaid("View updated.");
      open(view.id);
    }
    return result;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="flex min-w-0 grow items-center gap-2 sm:grow-0"
          onSubmit={(e) => {
            e.preventDefault();
            setSaid("");
            open(choice ?? view.id);
          }}
        >
          <label htmlFor={SELECT_ID} className="text-sm font-medium text-slate-700">
            View
          </label>
          <Select id={SELECT_ID} value={choice ?? view.id} onChange={(e) => setChoice(e.target.value)} className="sm:w-72">
            <optgroup label="Ready-made">
              {READY_VIEWS[page].map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </optgroup>
            {own.length ? (
              <optgroup label="Yours">
                {own.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.is_default ? " (opens first)" : ""}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </Select>
          <button type="submit" disabled={pending} className={buttonClass.secondary}>
            Open
          </button>
        </form>
        {changed ? <Badge tone="amber">Changed</Badge> : null}
        {children}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {changed && mine ? (
          <ActionForm action={update} resetOnSuccess={false} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={mine.id} />
            <input type="hidden" name="page" value={page} />
            <input type="hidden" name="query" value={query} />
            <SubmitButton variant="secondary">Update {mine.name}</SubmitButton>
          </ActionForm>
        ) : null}
        <button type="button" aria-expanded={saving} onClick={() => setSaving(!saving)} className={buttonClass.ghost}>
          Save as a view
        </button>
        <p role="status" className="text-sm text-green-700">
          {said}
        </p>
      </div>
      {note ? <p className="max-w-3xl text-sm text-slate-600">{note}</p> : null}

      {saving ? (
        <ActionForm action={save} resetOnSuccess={false} className="max-w-xl space-y-3 rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <input type="hidden" name="page" value={page} />
          <input type="hidden" name="query" value={query} />
          <Field label="Name" htmlFor="view-name" hint={`Keeps the ${MENU[page] ? "tab, search, filters and sorting" : "filters, sorting and columns"} of now. Only you can see it.`}>
            <Input id="view-name" name="name" required maxLength={MAX_VIEW_NAME} autoFocus />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name="first" className="size-4" /> Open this first{MENU[page] ? `, when you choose ${MENU[page]} in the menu` : ""}
          </label>
          <div className="flex gap-2">
            <SubmitButton>Save view</SubmitButton>
            <button type="button" onClick={() => setSaving(false)} className={buttonClass.secondary}>
              Cancel
            </button>
          </div>
        </ActionForm>
      ) : null}

      {own.length ? (
        <Details summary="Manage views">
          <ul className="divide-y divide-slate-100">
            {own.map((v) => (
              <ManagedView key={v.id} page={page} view={v} remove={remove(v.id)} say={setSaid} />
            ))}
          </ul>
        </Details>
      ) : null}
    </div>
  );
}

function ManagedView({ page, view, remove, say }: { page: ListPage; view: OwnView; remove: (state: FormState, formData: FormData) => Promise<FormState>; say: (text: string) => void }) {
  const [renaming, setRenaming] = useState(false);
  const first = async (state: FormState, formData: FormData) => {
    const result = await setDefaultView(state, formData);
    if (result.ok) say(view.is_default ? "The list opens as usual again." : `${view.name} opens first now.`);
    return result;
  };
  const rename = async (state: FormState, formData: FormData) => {
    const result = await renameView(state, formData);
    if (result.ok) {
      say("View renamed.");
      setRenaming(false);
    }
    return result;
  };
  return (
    <li className="space-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm font-medium wrap-anywhere text-slate-900">
          {view.name} {view.is_default ? <Badge>Opens first</Badge> : null}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-expanded={renaming} aria-label={`Rename ${view.name}`} onClick={() => setRenaming(!renaming)} className={buttonClass.ghost}>
            Rename
          </button>
          <ActionForm action={first} resetOnSuccess={false}>
            <input type="hidden" name="page" value={page} />
            <input type="hidden" name="id" value={view.is_default ? "" : view.id} />
            <SubmitButton variant="ghost">
              {view.is_default ? "Do not open first" : "Open this first"}
              <span className="sr-only">: {view.name}</span>
            </SubmitButton>
          </ActionForm>
          <ConfirmButton action={remove} fields={{ id: view.id }} label="Delete" ariaLabel={`Delete ${view.name}`} confirmText={`Delete the view ${view.name}? Your records stay.`} />
        </div>
      </div>
      {renaming ? (
        <ActionForm action={rename} className="flex max-w-xl flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={view.id} />
          <Field label="New name" htmlFor={`name-${view.id}`} className="grow">
            <Input id={`name-${view.id}`} name="name" defaultValue={view.name} required maxLength={MAX_VIEW_NAME} autoFocus />
          </Field>
          <SubmitButton variant="secondary">Save name</SubmitButton>
        </ActionForm>
      ) : null}
    </li>
  );
}
