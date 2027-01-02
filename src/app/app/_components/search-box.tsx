"use client";

import Form from "next/form";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { Input, buttonClass } from "@/components/ui";
import { SEARCH_LENGTH, groupHits, longEnough, searchHref, searchText, totalOf, type SearchAnswer, type SearchGroup } from "@/lib/search";
import { quickSearch } from "../search/actions";
import { NothingFound, SearchRows } from "./search-results";

const FIELD = "search-everything";
const PAGE = "/app/search";
const PAUSE = 250; // after the last key
const PATIENCE = 12_000; // the server gives up sooner, but the way there can be what is broken
const OFFLINE = "You are offline. Search needs a connection.";

type View = { q: string } & ({ state: "short" | "waiting" | "failed" | "offline" } | { state: "done"; groups: SearchGroup[] });

const nothing = () => () => {};
const onMac = () => /Mac|iP(hone|ad)/.test(navigator.platform);

/** The field at the top of every page, with its panel of results. On the search page only the shortcut: that page has a field of its own. */
export function SearchBox() {
  const path = usePathname();
  const router = useRouter();
  const mac = useSyncExternalStore(nothing, onMac, () => false);
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View | null>(null);
  const [said, setSaid] = useState<string | null>(null); // for screen readers. Null: not used yet

  // Next.js sends one action at a time and lets the others wait. So ask one question at a time, and then only the newest.
  const asking = useRef<object | null>(null);
  const wanted = useRef<string | null>(null); // the text whose answer may be shown
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const show = (next: View | null, words = "") => {
    timers.current.splice(0).forEach(clearTimeout);
    setView(next);
    setSaid(words);
  };
  const close = () => {
    wanted.current = null;
    show(null);
  };

  async function ask() {
    const q = wanted.current;
    if (q === null || asking.current) return;
    if (!navigator.onLine) return show({ q, state: "offline" });
    const question = (asking.current = {});
    let limit: ReturnType<typeof setTimeout> | undefined;
    const answer: SearchAnswer = await Promise.race([
      quickSearch(q),
      new Promise<SearchAnswer>((resolve) => (limit = setTimeout(() => resolve({ failed: true }), PATIENCE))),
    ]).catch(() => ({ failed: true }));
    clearTimeout(limit);
    if (asking.current !== question) return; // asked again meanwhile
    asking.current = null;
    if (wanted.current !== q) return void ask();
    if ("failed" in answer) return show({ q, state: navigator.onLine ? "failed" : "offline" });
    const groups = groupHits(answer.hits);
    const total = totalOf(groups);
    show({ q, state: "done", groups }, total ? `${total} ${total === 1 ? "result" : "results"}` : "No results");
  }

  /** Looks at the field again. Older results go at once: they never stand below a newer text. */
  function search(pause: number) {
    const q = searchText(field.current?.value);
    if (!q) return close();
    if (view?.q === q && view.state === "done") return;
    wanted.current = null;
    if (!longEnough(q)) return show({ q, state: "short" });
    show({ q, state: "waiting" });
    timers.current = [
      setTimeout(() => {
        wanted.current = q;
        void ask();
      }, pause),
      setTimeout(() => setSaid("Searching…"), pause + 300),
    ];
  }

  // Opening a page makes Next.js forget an action that is under way: its answer never comes. Ask again.
  useEffect(() => {
    if (!asking.current) return;
    asking.current = null;
    void ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the page changes
  }, [path]);
  useEffect(() => {
    const pending = timers.current;
    return () => pending.splice(0).forEach(clearTimeout);
  }, []);

  useEffect(() => {
    const shortcut = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      const target = document.getElementById(FIELD) as HTMLInputElement | null;
      if (!target?.getClientRects().length) return router.push(PAGE); // a phone width
      target.focus();
      target.select();
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [router]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.key === "Escape" && view) {
      e.preventDefault(); // the browser would empty the field
      field.current?.focus();
      return close();
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const links = [...(panel.current?.querySelectorAll("a") ?? [])];
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    const inField = document.activeElement === field.current;
    if ((at < 0 && !inField) || (inField && e.key === "ArrowUp")) return;
    e.preventDefault();
    if (inField && !view) return search(0);
    const next = e.key === "ArrowDown" ? Math.min(at + 1, links.length - 1) : at - 1;
    (next < 0 ? field.current : links[next])?.focus();
  }

  const onSubmit = (e: FormEvent) => {
    if (navigator.onLine) return close();
    e.preventDefault();
    show({ q: searchText(field.current?.value), state: "offline" });
  };
  const chosen = (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return; // opens in another tab
    if (field.current) field.current.value = "";
    close();
  };

  if (path === PAGE) return null;
  return (
    <header className="relative z-20 hidden px-8 pt-4 md:block" onKeyDown={onKeyDown} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && close()}>
      <div className="mx-auto max-w-6xl">
        <div className="relative max-w-xl">
          <Form action={PAGE} role="search" prefetch={false} onSubmit={onSubmit}>
            <label htmlFor={FIELD} className="sr-only">Search everything</label>
            <Input
              ref={field}
              id={FIELD}
              name="q"
              type="search"
              maxLength={SEARCH_LENGTH}
              autoComplete="off"
              placeholder="Search jobs, vendors, recruiters…"
              aria-keyshortcuts="Control+K Meta+K"
              className="pr-16"
              onFocus={() => setSaid((s) => s ?? "")}
              onInput={() => search(PAUSE)}
              onClick={() => !view && search(0)}
            />
            <kbd aria-hidden className="pointer-events-none absolute top-2.5 right-3 font-sans text-xs text-slate-500">{mac ? "⌘ K" : "Ctrl K"}</kbd>
          </Form>
          {said === null ? null : <p role="status" className="sr-only">{said}</p>}
          {view ? (
            // Focusable, because Safari does not focus a link that is clicked, and the panel would close under the click.
            <div ref={panel} tabIndex={-1} className="absolute inset-x-0 top-full mt-1 max-h-[75vh] overflow-y-auto rounded-lg bg-white p-2 shadow-lg ring-1 ring-slate-300 outline-none">
              <Panel
                view={view}
                onChoose={chosen}
                again={() => {
                  field.current?.focus();
                  search(0);
                }}
              />
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

function Panel({ view, onChoose, again }: { view: View; onChoose: (e: MouseEvent) => void; again: () => void }) {
  const { q, state } = view;
  if (state === "short") return <p className="px-3 py-2 text-sm text-slate-600">Type at least 2 characters.</p>;
  if (state === "waiting") return <p className="px-3 py-2 text-sm text-slate-600">Searching…</p>;
  if (state !== "done")
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm text-red-700">
        {state === "offline" ? OFFLINE : "Search did not work. Try again."}
        <button type="button" onClick={again} className={buttonClass.secondary}>Try again</button>
      </div>
    );
  if (!view.groups.length) return <NothingFound q={q} />;
  return view.groups.map(({ key, title, total, hits }) => (
    <section key={key} aria-labelledby={`found-${key}`} className="pb-2 last:pb-0">
      <h2 id={`found-${key}`} className="px-3 pt-2 pb-1 text-xs font-semibold text-slate-600">{title} ({total})</h2>
      <SearchRows hits={hits} q={q} onChoose={onChoose} />
      {total > hits.length ? (
        <Link
          href={searchHref(q, { at: key })}
          prefetch={false}
          onClick={onChoose}
          className="block rounded-md px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600"
        >
          All {total} {title.toLowerCase()}
        </Link>
      ) : null}
    </section>
  ));
}

/** The field of the search page. `ask`: it asks "Was I already submitted?" and goes on asking that. Without scripts it is a plain form that opens the page again. */
export function SearchPageForm({ q, ask }: { q: string; ask?: boolean }) {
  const field = useRef<HTMLInputElement>(null);
  const sent = useRef(q);
  const [offline, setOffline] = useState(false);
  // Back and forward show other results: then the field follows, but not while someone goes on typing after Enter.
  useEffect(() => {
    if (q !== sent.current && field.current) field.current.value = q;
    sent.current = q;
  }, [q]);
  return (
    <Form
      action={PAGE}
      role="search"
      prefetch={false}
      className="max-w-xl"
      onSubmit={(e) => {
        setOffline(!navigator.onLine);
        if (!navigator.onLine) e.preventDefault();
        else sent.current = searchText(field.current?.value);
      }}
    >
      {ask ? <input type="hidden" name="ask" value="submitted" /> : null}
      <label htmlFor={FIELD} className={ask ? "mb-1 block text-sm font-medium text-slate-700" : "sr-only"}>{ask ? "Client name or reference ID" : "Search everything"}</label>
      <div className="flex gap-2">
        <Input
          ref={field}
          id={FIELD}
          name="q"
          type="search"
          defaultValue={q}
          maxLength={SEARCH_LENGTH}
          autoComplete="off"
          autoFocus={!q}
          placeholder={ask ? undefined : "Search jobs, vendors, recruiters…"}
          aria-keyshortcuts="Control+K Meta+K"
        />
        <button type="submit" className={buttonClass.primary}>{ask ? "Check" : "Search"}</button>
      </div>
      {offline ? <p role="alert" className="mt-2 text-sm text-red-700">{OFFLINE}</p> : null}
    </Form>
  );
}

/** After "Show more": Next.js scrolls to the first new row but leaves the focus nowhere. */
export function FocusNew({ id }: { id: string }) {
  useEffect(() => {
    if (location.hash === `#${id}`) document.getElementById(id)?.focus({ preventScroll: true });
  }, [id]);
  return null;
}
