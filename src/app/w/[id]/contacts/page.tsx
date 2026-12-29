import Link from "next/link";
import type { Metadata } from "next";
import { Badge, Details, EmptyState, Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { CONTACT_TYPES, CONTACT_TYPE_LABEL, formatDay, formatWhen, searchTerm, type CrmContact } from "@/lib/crm";
import { dayKey } from "@/lib/timezone";
import { createContact } from "../_crm/actions";
import { crmPage, must } from "../_crm/context";
import { CrmForm } from "../_crm/form";
import { ContactFields, Pages } from "../_crm/parts";

export const metadata: Metadata = { title: "Contacts" };

const SIZE = 50;
type Search = { q?: string; type?: string; tag?: string; show?: string; page?: string };

export default async function ContactsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { supabase, ctx } = await crmPage((await params).id);
  const search = await searchParams;
  const base = `/w/${ctx.ws}/contacts`;
  const page = Math.min(Math.max(1, Math.trunc(Number(search.page)) || 1), 10_000);
  const q = searchTerm(String(search.q ?? ""));
  const type = CONTACT_TYPES.find((t) => t === search.type);
  const tag = String(search.tag ?? "").slice(0, 40);
  const show = search.show === "mine" || search.show === "due" ? search.show : "";
  const today = dayKey(new Date(), ctx.timeZone);

  let query = supabase
    .from("contacts")
    .select("*, company:companies(id, name)", { count: "exact" })
    .eq("workspace_id", ctx.ws)
    .order("full_name")
    .order("id")
    .range((page - 1) * SIZE, page * SIZE - 1);
  if (q) query = query.or(["full_name", "email", "title", "phone"].map((c) => `${c}.ilike.%${q}%`).join(","));
  if (type) query = query.eq("contact_type", type);
  if (tag) query = query.contains("tags", [tag]);
  if (show === "mine") query = query.eq("owner_id", ctx.userId);
  if (show === "due") query = query.lte("next_follow_up", today);
  const [res, companies] = await Promise.all([
    query,
    ctx.write ? supabase.from("companies").select("name").eq("workspace_id", ctx.ws).order("name").limit(500) : { data: [], error: null },
  ]);
  const past = res.error?.code === "PGRST103"; // a page after the last one
  const contacts = (past ? [] : must(res)) as CrmContact[];
  const total = res.count ?? 0;
  const filtered = Boolean(q || type || tag || show);
  const href = (n: number) => `${base}?${new URLSearchParams({ q, type: type ?? "", tag, show, page: String(n) })}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contacts"
        description={filtered ? `${total} found` : `${total} in this workspace`}
        action={
          ctx.write ? (
            <div className="flex gap-2">
              <Link href={`${base}/duplicates`} className={buttonClass.secondary}>
                Find duplicates
              </Link>
              <Link href={`${base}/import`} className={buttonClass.secondary}>
                Import
              </Link>
            </div>
          ) : null
        }
      />
      {ctx.write ? (
        <Details summary="Add a contact" open={total === 0 && !filtered && !past}>
          <CrmForm action={createContact} workspace={ctx.ws} submit="Save contact" className="space-y-4">
            <ContactFields companies={must(companies).map((c) => c.name as string)} team={ctx.team} />
          </CrmForm>
        </Details>
      ) : null}

      <form className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]" role="search">
        <Input name="q" defaultValue={q} aria-label="Search contacts" placeholder="Search name, email, phone or title" />
        <Select name="type" defaultValue={type ?? ""} aria-label="Type">
          <option value="">All types</option>
          {CONTACT_TYPES.map((t) => (
            <option key={t} value={t}>
              {CONTACT_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
        <Select name="show" defaultValue={show} aria-label="Show">
          <option value="">Everyone</option>
          <option value="due">Follow-up due</option>
          {ctx.team.length > 1 ? <option value="mine">Looked after by me</option> : null}
        </Select>
        {tag ? <input type="hidden" name="tag" value={tag} /> : null}
        <button className={buttonClass.secondary}>Search</button>
      </form>
      {filtered ? (
        <p className="text-sm text-slate-600">
          {tag ? `Tag: ${tag}. ` : ""}
          <Link href={base} className="text-indigo-600 hover:underline">
            Clear filters
          </Link>
        </p>
      ) : null}

      {contacts.length === 0 ? (
        <EmptyState title={filtered || past ? "No matches" : "No contacts yet"}>
          {filtered || past ? "Try a different search or clear the filters." : "Add the people you work with, or import them from a spreadsheet."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
          {contacts.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-56">
                <Link href={`${base}/${c.id}`} className="font-medium hover:text-indigo-700">
                  {c.full_name}
                </Link>
                <p className="truncate text-xs text-slate-500">{[c.title, c.company?.name, c.email, c.phone].filter(Boolean).join(" · ") || "No details yet"}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {c.contact_type ? <Badge tone="indigo">{CONTACT_TYPE_LABEL[c.contact_type]}</Badge> : null}
                {c.tags.map((t) => (
                  <Link key={t} href={`${base}?tag=${encodeURIComponent(t)}`}>
                    <Badge>{t}</Badge>
                  </Link>
                ))}
              </div>
              <p className="text-xs text-slate-500 sm:w-40 sm:text-right">
                {c.next_follow_up ? (
                  <span className={c.next_follow_up <= today ? "font-medium text-amber-800" : ""}>Follow up {formatDay(c.next_follow_up)}</span>
                ) : c.last_contacted_at ? (
                  `Last contact ${formatWhen(c.last_contacted_at, ctx.timeZone, false)}`
                ) : (
                  "Not contacted yet"
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Pages page={page} size={SIZE} total={total} href={href} />
    </div>
  );
}
