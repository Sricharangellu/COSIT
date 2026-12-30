"use client";

import { useEffect, useId, useRef, useState } from "react";
import { buttonClass } from "@/components/ui";
import { listHref, tableColumns, visibleColumns, type ListState } from "@/lib/filters";
import { LISTS, type ListName } from "@/lib/list-defs";
import { useList } from "./list-nav";

/** Which columns the table shows. Applies at once. The choice is in the address, so a saved view keeps it. */
export function ColumnPicker({ list, path, state }: { list: ListName; path: string; state: ListState }) {
  const def = LISTS[list];
  const { go, pending } = useList();
  const [open, setOpen] = useState(false);
  // Several quick clicks: the next one starts from the last, not from what the page still shows.
  const [chosen, setChosen] = useState<string[] | null>(null);
  const saved = visibleColumns(def, state).map((c) => c.key);
  const shown = pending && chosen ? chosen : saved;
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const show = (keys: string[] | null) => {
    const usual = visibleColumns(def, { columns: null }).map((c) => c.key);
    setChosen(keys ?? usual);
    go(listHref(path, def, { ...state, columns: keys && keys.join() !== usual.join() ? keys : null }), { replace: true });
  };
  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        box.current?.querySelector("button")?.focus();
      }}
    >
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={buttonClass.secondary}>
        Columns
      </button>
      <fieldset id={id} hidden={!open} className="absolute right-0 z-20 mt-1 w-64 rounded-lg bg-white p-4 shadow-lg ring-1 ring-slate-300">
        <legend className="sr-only">Columns of the table</legend>
        <div className="max-h-80 space-y-0.5 overflow-y-auto p-0.5">
          {tableColumns(def).filter((c) => !c.fixed).map((c) => (
            <label key={c.key} className="flex min-h-7 items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                className="size-4"
                checked={shown.includes(c.key)}
                onChange={(e) => {
                  const wanted = e.target.checked ? [...shown, c.key] : shown.filter((k) => k !== c.key);
                  show(tableColumns(def).map((x) => x.key).filter((k) => wanted.includes(k)));
                }}
              />
              {c.label}
            </label>
          ))}
        </div>
        <button type="button" onClick={() => show(null)} className={`${buttonClass.ghost} mt-2`}>
          Reset columns
        </button>
      </fieldset>
    </div>
  );
}
