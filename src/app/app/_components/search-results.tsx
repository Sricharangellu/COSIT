import Link from "next/link";
import type { MouseEvent } from "react";
import { foundIn, hitHref, hitLine, markParts, type SearchHit } from "@/lib/search";

function Marked({ text, q }: { text: string; q: string }) {
  return markParts(text, q).map((part, i) => (part.match ? <mark key={i} className="bg-indigo-50 font-bold text-inherit">{part.text}</mark> : part.text));
}

/** Results as plain links, for the panel below the search field and for the search page. `id` names the rows, so that a link can lead to one. */
export function SearchRows({ hits, q, id, onChoose }: { hits: SearchHit[]; q: string; id?: string; onChoose?: (e: MouseEvent) => void }) {
  return (
    <ul>
      {hits.map((hit, i) => {
        const [line, where] = [hitLine(hit), foundIn(hit)];
        return (
          <li key={hit.id}>
            {/* Not loaded ahead: the panel changes with every word. */}
            <Link
              id={id && `${id}-${i + 1}`}
              href={hitHref(hit)}
              prefetch={false}
              onClick={onChoose}
              className="block min-h-11 rounded-md px-3 py-2 text-sm hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600"
            >
              <span className="line-clamp-2 font-medium wrap-anywhere text-slate-900"><Marked text={hit.title} q={q} /></span>
              {line ? <span className="line-clamp-2 text-xs wrap-anywhere text-slate-600"><Marked text={line} q={q} /></span> : null}
              {where ? <span className="block text-xs text-slate-600">{where}</span> : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function NothingFound({ q }: { q: string }) {
  return (
    <div className="px-3 py-2 text-sm">
      <p className="font-medium wrap-anywhere text-slate-900">Nothing matches &quot;{q}&quot;.</p>
      <p className="mt-1 text-slate-600">Check the spelling, or search by part of a name, an email address or a phone number.</p>
    </div>
  );
}
