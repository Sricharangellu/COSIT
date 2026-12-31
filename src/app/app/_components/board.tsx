"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { Select, buttonClass, cn } from "@/components/ui";
import { nameOf } from "@/lib/bulk";
import { OVER } from "@/lib/list-defs";
import { moveLabel, moveOf, STAGE_LABEL, type Move, type Stage } from "@/lib/stages";
import type { MoveState } from "../move-actions";
import { CardContent, type BoardCard } from "./board-card";
import { ListLink } from "./list-nav";
import { NextLink, StageMenu, type StageMenuRef } from "./stage-menu";

export type BoardColumn = { stage: Stage; cards: BoardCard[]; total: number; all: string };
type Note = { id: string; now: Move; ok: boolean; text: string; next: MoveState["next"] };

const wide = () => window.matchMedia("(width >= 48rem)").matches;
const cardId = (id: string) => `card-${id}`;
const COLUMN_SELECT = "board-column";
const stageOf = (move: Move): Stage => (move === "screening" ? "submitted" : move);

/**
 * The submissions by status. On a phone one status at a time. A card moves with its menu, or by dragging it with a mouse, which presses the
 * same button. `column`: the status a phone shows first. `narrowed`: a filter chose the columns, so none is folded.
 */
export function Board({ columns, from, column, narrowed, timeZone }: { columns: BoardColumn[]; from: string; column: Stage | null; narrowed: boolean; timeZone: string }) {
  const [chosen, setChosen] = useState<Stage>(() => column ?? columns.find((c) => c.total)?.stage ?? columns[0]!.stage);
  const onPhone = columns.some((c) => c.stage === chosen) ? chosen : columns[0]!.stage;
  const [opened, setOpened] = useState<ReadonlySet<Stage>>(new Set());
  const isOpen = (stage: Stage) => narrowed || !OVER.includes(stage) || opened.has(stage);
  const [dragged, setDragged] = useState<{ id: string; from: Stage } | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  /** Dropped cards that are being saved. Each stands in the new column until the page shows that it left the old one, or the answer is no. */
  const [dropped, setDropped] = useState<ReadonlyMap<string, { from: Stage; to: Stage }>>(new Map());
  const [shown, setShown] = useState(columns);
  if (shown !== columns) {
    // Otherwise a card that later comes back to the old column with its menu would stay hidden there.
    setShown(columns);
    setDropped(new Map([...dropped].filter(([id, { from }]) => columns.some((c) => c.stage === from && c.cards.some((card) => card.id === id)))));
  }
  const [note, setNote] = useState<Note | null>(null);
  const status = useRef<HTMLDivElement>(null);
  const menus = useRef(new Map<string, StageMenuRef>());
  const wanted = useRef<{ id: string; now: Move; before: BoardColumn[] } | null>(null);

  // After a move the card stands somewhere else, and the page may show it a moment later.
  useEffect(() => {
    const want = wanted.current;
    if (!want) return;
    const card = document.getElementById(cardId(want.id));
    if (wide() && card?.dataset.now === want.now && card.checkVisibility()) {
      wanted.current = null;
      card.querySelector("select")?.focus();
    } else if (columns !== want.before) {
      wanted.current = null; // not among the first cards, in a folded column, or left out by the filters
      status.current?.focus();
    }
  }, [columns, note]);

  const show = (stage: Stage, focus?: true) => {
    setChosen(stage);
    setOpened((now) => new Set([...now, stage]));
    const address = new URL(window.location.href);
    address.searchParams.set("column", stage);
    window.history.replaceState(null, "", address);
    if (focus) requestAnimationFrame(() => (wide() ? document.getElementById(`toggle-${stage}`) : document.getElementById(COLUMN_SELECT))?.focus());
  };

  const settle = (card: BoardCard) => (r: MoveState | null) => {
    if (!r?.ok) setDropped((all) => new Map([...all].filter(([id]) => id !== card.id)));
    if (!r?.now) return; // the question or the message stands on the card
    setNote({ id: card.id, now: r.now, ok: Boolean(r.ok), text: r.message ?? r.error ?? "", next: r.next });
    wanted.current = { id: card.id, now: r.now, before: columns };
  };

  const accept = (e: DragEvent, stage: Stage) => {
    if (!dragged) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setOver(stage);
  };

  const drop = (to: Stage) => {
    const card = dragged && columns.flatMap((c) => c.cards).find((c) => c.id === dragged.id);
    setDragged(null);
    setOver(null);
    if (!card || card.pipeline_stage === to) return;
    setNote(null);
    setDropped((all) => new Map([...all, [card.id, { from: card.pipeline_stage, to }]]));
    menus.current.get(card.id)?.move(to);
  };

  const at = note && columns.find((c) => c.cards.some((x) => x.id === note.id && moveOf(x) === note.now));
  const said = note ? stageOf(note.now) : null;
  const incoming = (stage: Stage) => columns.flatMap((c) => c.cards).filter((c) => dropped.get(c.id)?.to === stage && dropped.get(c.id)?.from === c.pipeline_stage);

  return (
    <div className="space-y-3">
      <div ref={status} tabIndex={-1} className={cn("rounded-md text-sm focus:outline-2 focus:outline-offset-4 focus:outline-indigo-600", at && isOpen(at.stage) && "md:sr-only")}>
        <p role="status" className={note?.ok ? "text-green-700" : "text-red-700"}>{note?.text}</p>
        {note ? <NextLink of={note} /> : null}
        {said && columns.some((c) => c.stage === said) && (onPhone !== said || !isOpen(said)) ? (
          <button type="button" onClick={() => show(said, true)} className={cn("mt-1", buttonClass.secondary, isOpen(said) && "md:hidden")}>
            Show {STAGE_LABEL[said]}
          </button>
        ) : null}
      </div>

      <div className="flex items-center gap-2 md:hidden">
        <label htmlFor={COLUMN_SELECT} className="text-sm font-medium text-slate-700">Status</label>
        <Select id={COLUMN_SELECT} value={onPhone} onChange={(e) => show(e.target.value as Stage)}>
          {columns.map((c) => <option key={c.stage} value={c.stage}>{`${STAGE_LABEL[c.stage]} (${c.total.toLocaleString("en-US")})`}</option>)}
        </Select>
      </div>

      {/* Both directions scroll in here, so that the names of the columns and the bar at the bottom stay in reach. "relative" keeps the hidden
          words for screen readers in here too: without it they make the page itself scroll sideways. */}
      <div role="region" aria-label="Pipeline board" tabIndex={0} className="relative md:max-h-[calc(100dvh-6rem)] md:overflow-auto md:rounded-lg md:focus-visible:outline-2 md:focus-visible:outline-indigo-600">
        <div className="md:flex md:w-max md:gap-3 md:p-0.5">
          {columns.map(({ stage, cards, total, all }) => {
            const open = isOpen(stage);
            const target = dragged && dragged.from !== stage && over === stage;
            return (
              <section
                key={stage}
                aria-labelledby={`column-${stage}`}
                data-column={stage}
                // Both events: the card can be let go right after the pointer came upon something new.
                onDragEnter={(e) => accept(e, stage)}
                onDragOver={(e) => accept(e, stage)}
                onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(stage);
                }}
                className={cn("rounded-lg bg-slate-100 md:block md:shrink-0", stage !== onPhone && "hidden", open ? "md:w-68" : "md:w-32", target && "outline-2 outline-indigo-600")}
              >
                <h2 id={`column-${stage}`} className={cn("flex items-center justify-between gap-2 rounded-t-lg bg-slate-100 px-3 pt-3 pb-2 text-sm font-semibold text-slate-700 md:sticky md:top-0 md:z-10", !open && "md:flex-wrap")}>
                  {STAGE_LABEL[stage]}
                  <span className="rounded-full bg-white px-2 text-xs text-slate-600">{total.toLocaleString("en-US")}</span>
                </h2>
                {OVER.includes(stage) && !narrowed ? (
                  <button
                    type="button"
                    id={`toggle-${stage}`}
                    aria-expanded={open}
                    aria-controls={`cards-${stage}`}
                    onClick={() => setOpened((now) => new Set(open ? [...now].filter((s) => s !== stage) : [...now, stage]))}
                    className="mx-3 mb-2 hidden rounded-sm text-sm text-indigo-700 underline focus-visible:outline-2 focus-visible:outline-indigo-600 md:block"
                  >
                    {open ? "Hide" : "Show"}<span className="sr-only"> {STAGE_LABEL[stage]}</span>
                  </button>
                ) : null}
                {target ? <p aria-hidden className="px-3 pb-2 text-xs font-medium text-indigo-700">Move to {STAGE_LABEL[stage]}</p> : null}
                {incoming(stage).map((c) => (
                  <div key={c.id} aria-hidden className="mx-3 mb-2 rounded-md bg-white p-3 text-sm opacity-70 shadow-sm ring-1 ring-slate-200">
                    <p className="line-clamp-2 font-medium wrap-anywhere">{c.job_title}</p>
                    <p className="text-xs text-slate-600">Saving…</p>
                  </div>
                ))}
                <div id={`cards-${stage}`} className={cn("px-3 pb-3", !open && "md:hidden")}>
                  {cards.length ? (
                    <ul className="space-y-2">
                      {cards.map((c) => {
                        const saving = dropped.get(c.id)?.from === stage;
                        return (
                          <li
                            key={c.id}
                            id={cardId(c.id)}
                            data-now={moveOf(c)}
                            aria-label={`${nameOf(c)}, ${moveLabel(moveOf(c))}`}
                            draggable={!saving}
                            onDragStart={(e) => {
                              e.dataTransfer.effectAllowed = "move";
                              e.dataTransfer.setData("text/plain", c.job_title);
                              setDragged({ id: c.id, from: stage });
                            }}
                            onDragEnd={() => {
                              setDragged(null);
                              setOver(null);
                            }}
                            className={cn("scroll-mt-12 rounded-md bg-white p-3 shadow-sm ring-1 ring-slate-200 md:cursor-grab", dragged?.id === c.id && "opacity-50", saving && "hidden")}
                          >
                            <CardContent card={c} from={from} timeZone={timeZone}>
                              <StageMenu
                                ref={(menu) => {
                                  if (menu) menus.current.set(c.id, menu);
                                  return () => void menus.current.delete(c.id);
                                }}
                                submission={c}
                                name={nameOf(c)}
                                onResult={settle(c)}
                              />
                              {note?.id === c.id ? (
                                <div className="mt-2 hidden text-xs md:block">
                                  <p aria-hidden className={note.ok ? "text-green-700" : "text-red-700"}>{note.text}</p>
                                  <NextLink of={note} />
                                </div>
                              ) : null}
                            </CardContent>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-sm text-slate-600">None</p>
                  )}
                  {total > cards.length ? (
                    <p className="mt-3 text-sm">
                      <ListLink href={all} className="text-indigo-700 underline">Show all {total.toLocaleString("en-US")} in the table</ListLink>
                    </p>
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
