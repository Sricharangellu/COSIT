import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { groupHits, longEnough, searchHref, searchText, totalOf } from "@/lib/search";
import { FocusNew, SearchPageForm } from "../_components/search-box";
import { NothingFound, SearchRows } from "../_components/search-results";
import { AskLink, SubmittedAnswer } from "../_components/submitted-answer";
import { searchAll } from "./search-all";
import { loadSubmitted } from "./submitted-data";

type Props = { searchParams: Promise<{ q?: string | string[]; more?: string | string[]; ask?: string | string[] }> };
const ASK = "Was I already submitted?";

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return { title: (await searchParams).ask === "submitted" ? ASK : "Search" };
}

const FEW = 20;
const MOST = 50; // search_all() returns no more

export default async function SearchPage({ searchParams }: Props) {
  await requireUser();
  const sp = await searchParams;
  const q = searchText(sp.q);
  const more = typeof sp.more === "string" ? sp.more.split(",") : [];
  // submittedHref() leads here: one question, which always gets an answer.
  if (sp.ask === "submitted")
    return (
      <div className="space-y-6">
        <PageHeader title={ASK} description="Type a client or a reference ID to see who sent you there, when and at what rate. It looks at every job in COSIT." />
        <SearchPageForm q={q} ask />
        {longEnough(q) ? (
          <Suspense key={`ask ${q}`} fallback={<p role="status" className="text-sm text-slate-600">Checking your submissions…</p>}>
            <SubmittedAnswer q={q} always />
          </Suspense>
        ) : q ? (
          <p role="status" className="text-sm text-slate-600">Type at least 2 characters.</p>
        ) : null}
        <p className="text-sm">
          <Link href={q ? searchHref(q) : "/app/search"} prefetch={false} className="inline-block text-indigo-700 underline wrap-anywhere max-sm:py-3">Search everything{q ? ` for "${q}"` : ""} instead</Link>
        </p>
      </div>
    );
  return (
    <div className="space-y-6">
      <PageHeader title="Search" description="Jobs, submissions, vendors, companies, recruiters and contacts." />
      <SearchPageForm q={q} />
      {longEnough(q) ? (
        // Another search starts empty, so that no older results stand below the new words. Neither part waits for the other, or fails with it.
        <>
          <Suspense key={`sent ${q}`} fallback={<AskLink q={q} />}>
            <SubmittedAnswer q={q} always={false} />
          </Suspense>
          <Suspense key={q} fallback={<p role="status" className="text-sm text-slate-600">Searching…</p>}>
            <Results q={q} more={more} />
          </Suspense>
        </>
      ) : (
        <>
          {q ? <p role="status" className="text-sm text-slate-600">Type at least 2 characters.</p> : null}
          <AskLink q={q} />
        </>
      )}
    </div>
  );
}

async function Results({ q, more }: { q: string; more: string[] }) {
  const { supabase } = await requireUser();
  const answer = await searchAll(supabase, q, more.length ? MOST : FEW);
  if ("failed" in answer)
    return (
      <div role="alert" className="text-sm text-red-700">
        <Form action="/app/search" prefetch={false} className="flex flex-wrap items-center gap-3">
          Search did not work. Try again.
          <input type="hidden" name="q" value={q} />
          <button className={buttonClass.secondary}>Try again</button>
        </Form>
      </div>
    );
  const groups = groupHits(answer.hits);
  if (!groups.length) {
    // "REQ 7781" finds no record word for word, but the answer above may show the submission for REQ-7781.
    const { value } = await loadSubmitted(q);
    return value?.client.length || value?.reference.length ? null : <div role="status"><NothingFound q={q} /></div>;
  }
  const total = totalOf(groups);
  return (
    <div className="space-y-6">
      <p role="status" className="text-sm text-slate-600">{total} {total === 1 ? "result" : "results"}</p>
      {groups.length > 1 ? (
        <nav aria-label="Results" className="flex flex-wrap gap-x-4 text-sm">
          {groups.map((g) => <a key={g.key} href={`#${g.key}`} className="py-2 text-indigo-700 hover:underline">{g.title} ({g.total})</a>)}
        </nav>
      ) : null}
      {groups.map(({ key, title, total, hits }) => {
        const shown = more.includes(key) ? hits : hits.slice(0, FEW);
        return (
          <section key={key} aria-labelledby={key} className="rounded-lg bg-white p-3 shadow-sm ring-1 ring-slate-200">
            <h2 id={key} className="px-3 py-2 text-base font-semibold text-slate-900">{title} ({total})</h2>
            <SearchRows hits={shown} q={q} id={key} />
            {shown.length > FEW ? <FocusNew id={`${key}-${FEW + 1}`} /> : null}
            {total <= shown.length ? null : more.includes(key) ? (
              <p className="px-3 py-2 text-sm text-slate-600">These are the first {shown.length} of {total}. Add a word to find the others.</p>
            ) : (
              // Leads to the first row that is new.
              <Link
                href={searchHref(q, { more: [...more, key], at: `${key}-${FEW + 1}` })}
                prefetch={false}
                className="block rounded-md px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-slate-100"
              >
                Show more {title.toLowerCase()}
              </Link>
            )}
          </section>
        );
      })}
    </div>
  );
}
