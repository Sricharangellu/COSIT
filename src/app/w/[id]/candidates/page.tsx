import Link from "next/link";
import type { Metadata } from "next";
import { z } from "zod";
import { Badge, Details, EmptyState, Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { searchTerm } from "@/lib/crm";
import { ARRANGEMENT_LABEL, type Candidate } from "@/lib/recruiting";
import { must, recruitingPage } from "../_crm/context";
import { CrmForm } from "../_crm/form";
import { Pages } from "../_crm/parts";
import { createCandidate } from "../_recruiting/actions";
import { ApprovalBadge, CANDIDATE_COLUMNS, CandidateFields } from "../_recruiting/parts";

export const metadata: Metadata = { title: "Candidates" };

const SIZE = 50;

type Search = { q?: string; skill?: string; show?: string; page?: string; contact?: string };

export default async function CandidatesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { supabase, ctx } = await recruitingPage((await params).id);
  const search = await searchParams;
  const base = `/w/${ctx.ws}/candidates`;
  const page = Math.min(Math.max(1, Math.trunc(Number(search.page)) || 1), 10_000);
  const q = searchTerm(String(search.q ?? ""));
  const skill = String(search.skill ?? "").trim().toLowerCase().slice(0, 40);
  const show = search.show === "mine" || search.show === "inactive" ? search.show : "";
  const contactId = z.uuid().safeParse(search.contact).data;

  let query = supabase
    .from("candidates")
    .select(CANDIDATE_COLUMNS, { count: "exact" })
    .eq("workspace_id", ctx.ws)
    .eq("status", show === "inactive" ? "inactive" : "active")
    .order("contact(full_name)")
    .order("id")
    .range((page - 1) * SIZE, page * SIZE - 1);
  if (q) query = query.ilike("contact.full_name", `%${q}%`);
  if (skill) query = query.contains("skills", [skill]);
  if (show === "mine") query = query.eq("owner_id", ctx.userId);
  const [res, companies, contact] = await Promise.all([
    query,
    ctx.write ? supabase.from("companies").select("name").eq("workspace_id", ctx.ws).order("name").limit(500) : { data: [], error: null },
    contactId ? supabase.from("contacts").select("id, full_name").eq("workspace_id", ctx.ws).eq("id", contactId).maybeSingle() : { data: null, error: null },
  ]);
  const past = res.error?.code === "PGRST103"; // a page after the last one
  const candidates = (past ? [] : must(res)) as unknown as Candidate[];
  const total = res.count ?? 0;
  const filtered = Boolean(q || skill || show);
  const person = must(contact) as { id: string; full_name: string } | null;

  return (
    <div className="space-y-6">
      <PageHeader title="Candidates" description={filtered ? `${total} found` : `${total} active`} />
      {ctx.write ? (
        <Details key={person?.id} summary={person ? `Make ${person.full_name} a candidate` : "Add a candidate"} open={Boolean(person) || (total === 0 && !filtered && !past)}>
          <CrmForm action={createCandidate} workspace={ctx.ws} submit="Save candidate" className="space-y-4">
            {person ? <input type="hidden" name="$contact" value={person.id} /> : null}
            <CandidateFields companies={must(companies).map((c) => c.name as string)} team={ctx.team} person={person ? "existing" : "new"} />
          </CrmForm>
        </Details>
      ) : null}
      <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]" role="search">
        <Input name="q" defaultValue={q} aria-label="Search candidates" placeholder="Search name" />
        <Input name="skill" defaultValue={skill} aria-label="Skill" placeholder="Skill, such as java" />
        <Select name="show" defaultValue={show} aria-label="Show">
          <option value="">Active</option>
          {ctx.team.length > 1 ? <option value="mine">Looked after by me</option> : null}
          <option value="inactive">Inactive</option>
        </Select>
        <button className={buttonClass.secondary}>Search</button>
      </form>
      {filtered ? (
        <Link href={base} className="text-sm text-indigo-600 hover:underline">
          Clear filters
        </Link>
      ) : null}
      {candidates.length === 0 ? (
        <EmptyState title={filtered || past ? "No matches" : "No candidates yet"}>
          {filtered || past ? "Try a different search or clear the filters." : "Add someone here, or open a contact and choose Make candidate."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
          {candidates.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-56">
                <Link href={`${base}/${c.id}`} className="font-medium hover:text-indigo-700">
                  {c.contact.full_name}
                </Link>
                <p className="truncate text-xs text-slate-500">{[c.contact.title, ARRANGEMENT_LABEL[c.arrangement], c.location, c.availability].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {c.skills.slice(0, 6).map((s) => (
                  <Link key={s} href={`${base}?skill=${encodeURIComponent(s)}`}>
                    <Badge>{s}</Badge>
                  </Link>
                ))}
              </div>
              <ApprovalBadge candidate={c} />
            </li>
          ))}
        </ul>
      )}
      <Pages page={page} size={SIZE} total={total} href={(n) => `${base}?${new URLSearchParams({ q, skill, show, page: String(n) })}`} />
    </div>
  );
}
