"use client";

import { useEffect, useEffectEvent, useId, useImperativeHandle, useRef, useState, type ComponentProps, type Ref } from "react";
import { flushSync, useFormStatus } from "react-dom";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select, buttonClass } from "@/components/ui";
import { moveLabel, moveOf, movesFor, type Move } from "@/lib/stages";
import type { Submission } from "@/lib/types";
import type { FormState } from "@/lib/validation";
import { moveSubmission, type MoveState } from "../move-actions";
import { DuplicateQuestion } from "./duplicate-question";
import { EditLink } from "./edit-link";

export type StageMenuRef = { move: (to: Move) => void };
type Shown = Pick<Submission, "id" | "status" | "pipeline_stage" | "vendor_id">;

/**
 * Moves a submission to another status. Nothing is saved before "Move" is pressed, and what needs an answer is asked right here. `name`: which
 * one it is, for screen readers. `onResult`: the parent then shows where it went, because it may show the submission somewhere else after that;
 * null means that nobody knows whether it was saved. `ref`: for dropping a card, which presses "Move".
 */
export function StageMenu({ submission: s, name, onResult, ref }: { submission: Shown; name: string; onResult?: (result: MoveState | null) => void; ref?: Ref<StageMenuRef> }) {
  const now = moveOf(s);
  const [choice, setChoice] = useState<Move>(now);
  const [asked, setAsked] = useState<MoveState | null>(null);
  const [result, setResult] = useState<MoveState | null>(null);
  // Saved here or elsewhere: the list shows the new place.
  const [seen, setSeen] = useState(now);
  if (seen !== now) {
    setSeen(now);
    setChoice(now);
    setAsked(null);
  }
  const moves = movesFor(s);
  // A card can be dropped where the menu does not lead. The server then says why not.
  if (!moves.includes(choice)) moves.push(choice);
  const id = useId();
  const select = useRef<HTMLSelectElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useImperativeHandle(ref, () => ({
    move(to) {
      flushSync(() => {
        setChoice(to);
        setAsked(null);
      });
      select.current?.form?.requestSubmit();
    },
  }));

  const run = async (state: FormState, formData: FormData): Promise<FormState> => {
    let r: MoveState;
    try {
      r = await moveSubmission(state, formData);
    } catch (error) {
      setResult({}); // the form says it
      onResult?.(null);
      throw error;
    }
    if (r.confirm) setAsked(r);
    else if (r.ok || r.now || r.conflict) setAsked(null); // after any other failure the question stays, with the date that was typed
    setResult(r);
    onResult?.(r);
    return onResult && r.now ? { ok: r.ok } : r;
  };

  useEffect(() => {
    if (asked) heading.current?.focus();
  }, [asked]);
  const settled = () => {
    // The button that was pressed is gone or was off for a moment. A question and a wrong field take the focus themselves.
    if (!result || result.confirm || result.conflict || result.fieldErrors) return;
    const at = document.activeElement;
    if (at === document.body || (at && select.current?.form?.contains(at))) select.current?.focus();
  };
  useEffect(() => {
    // Chosen while the page was still loading: nobody was listening yet, so "Move" would never appear.
    const early = select.current?.value as Move | undefined;
    if (early) setChoice(early);
  }, []);

  const cancel = () => {
    setAsked(null);
    setChoice(now);
    select.current?.focus();
  };

  return (
    <div className="min-w-0">
      <ActionForm action={run} resetOnSuccess={false}>
        <input type="hidden" name="id" value={s.id} />
        <input type="hidden" name="$from" value={`${s.pipeline_stage}:${s.status}`} />
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className="text-xs font-medium text-slate-600">
            Move to<span className="sr-only">: {name}</span>
          </label>
          <MoveSelect
            ref={select}
            settled={settled}
            id={id}
            name="stage"
            value={choice}
            onChange={(e) => {
              setChoice(e.target.value as Move);
              setAsked(null);
              setResult(null);
            }}
            className="w-auto max-w-full flex-1 py-1.5"
          >
            {moves.map((m) => (
              <option key={m} value={m}>
                {moveLabel(m)}
              </option>
            ))}
          </MoveSelect>
          {choice !== now && !asked ? <SubmitButton variant="secondary" className="py-1.5">Move</SubmitButton> : null}
        </div>
        {asked ? (
          <div role="group" aria-labelledby={`${id}-ask`} className="mt-2 space-y-2 rounded-lg bg-amber-50 p-3 text-sm wrap-anywhere text-amber-900 ring-1 ring-amber-200">
            <h3 ref={heading} id={`${id}-ask`} tabIndex={-1} className="font-semibold outline-none">
              Move to {moveLabel(choice)}?
            </h3>
            {asked.confirm!.split("\n").map((line) => <p key={line}>{line}</p>)}
            {asked.sentOn ? (
              <Field label="Date sent" htmlFor={`${id}-sent`}>
                <Input id={`${id}-sent`} name="sent_on" type="date" max={asked.sentOn} defaultValue={asked.sentOn} />
              </Field>
            ) : null}
            <input type="hidden" name="$confirmed" value={asked.confirm} />
            {asked.twice ? <input type="hidden" name="$allowDuplicate" value="1" /> : null}
            {asked.rtrAlso ? <input type="hidden" name="$rtrAlso" value={asked.rtrAlso} /> : null}
            <div className="flex flex-wrap gap-2 pt-1">
              <SubmitButton>{asked.twice || asked.rtrAlso ? "Move anyway" : "Move"}</SubmitButton>
              <button type="button" onClick={cancel} className={buttonClass.secondary}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}
        <DuplicateQuestion />
      </ActionForm>
      {onResult || !result?.ok ? null : <NextLink of={result} />}
    </div>
  );
}

/** Off while a move is being saved: the page then shows the submission anew, and would forget what was chosen meanwhile. */
function MoveSelect({ settled, ...props }: ComponentProps<typeof Select> & { settled: () => void }) {
  const { pending } = useFormStatus();
  const after = useEffectEvent(settled);
  useEffect(() => {
    if (!pending) after();
  }, [pending]);
  return <Select disabled={pending} {...props} />;
}

/** Where to record what belongs to the new status: the time of an interview, the end of an RTR. */
export function NextLink({ of: { id, next } }: { of: Pick<MoveState, "id" | "next"> }) {
  return next ? (
    <p className="mt-1 text-sm">
      <EditLink page={`/app/submissions/${id}`} field={next.field}>{next.label}</EditLink>
    </p>
  ) : null;
}

/** The same in a window of its own, for a row of a table. `moved`: also when it was found somewhere else than the list showed. */
export function MoveDialog({ submission, name, close, moved }: { submission: Shown; name: string; close: () => void; moved: (result: MoveState) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onClose={close}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg bg-white p-5 text-left text-slate-900 shadow-xl backdrop:bg-slate-900/40"
    >
      <h2 id={id} className="mb-4 font-semibold wrap-anywhere">
        Move {name}
      </h2>
      <StageMenu
        submission={submission}
        name={name}
        onResult={(r) => {
          if (r?.now) moved(r);
        }}
      />
      <div className="mt-5 flex justify-end">
        <button type="button" onClick={() => dialog.current?.close()} className={buttonClass.ghost}>
          Close
        </button>
      </div>
    </dialog>
  );
}
