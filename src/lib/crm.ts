import { z } from "zod";
import { parseCsv, toCsv } from "@/lib/csv";
import { ACTIVITY_KINDS, COMPANY_KINDS } from "@/lib/domain";
import { dayKey } from "@/lib/timezone";

// Contacts, companies, tasks and activities of a workspace. No I/O here, so it is easy to unit test.

export const CONTACT_TYPES = ["recruiter", "vendor", "employer", "client", "candidate", "consultant", "partner", "other"] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];
export const CONTACT_TYPE_LABEL: Record<ContactType, string> = {
  recruiter: "Recruiter",
  vendor: "Vendor",
  employer: "Employer",
  client: "Client",
  candidate: "Candidate",
  consultant: "Consultant",
  partner: "Business partner",
  other: "Other",
};

export type CrmContact = {
  id: string;
  company_id: string | null;
  full_name: string;
  title: string | null;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  notes: string | null;
  contact_type: ContactType | null;
  source: string | null;
  tags: string[];
  next_follow_up: string | null;
  owner_id: string | null;
  last_contacted_at: string | null;
  company: { id: string; name: string } | null;
};
export type CrmTask = {
  id: string;
  title: string;
  due_at: string | null;
  completed_at: string | null;
  assignee_id: string | null;
  contact: { id: string; full_name: string } | null;
  company: { id: string; name: string } | null;
};
export type Teammate = { user_id: string; full_name: string | null; email: string };

export const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .nullish()
    .transform((v) => v || null);
export const id = text(36).refine((v) => v === null || z.uuid().safeParse(v).success, "Choose from the list");
export const idRequired = (message: string) => id.refine((v) => v !== null, message);
const link = text(300).refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), "Enter a full link starting with https://");

export const MAX_TAGS = 20;
export function parseTags(value: string | null | undefined): string[] {
  return [...new Set((value ?? "").split(/[,;]/).map((t) => t.trim().toLowerCase()).filter(Boolean))].sort();
}

export const contactSchema = z.object({
  full_name: z.string().trim().min(1, "Enter a name").max(120, "Name must be 120 characters or fewer"),
  company_name: text(160),
  title: text(120),
  email: text(254).refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email address"),
  phone: text(40),
  linkedin_url: link,
  contact_type: z
    .union([z.enum(CONTACT_TYPES), z.literal("")], "Choose a type from the list")
    .nullish()
    .transform((v) => v || null),
  source: text(120),
  tags: z
    .string()
    .nullish()
    .transform(parseTags)
    .refine((t) => t.length <= MAX_TAGS, `Use up to ${MAX_TAGS} tags`)
    .refine((t) => t.every((x) => x.length <= 40), "Tags must be 40 characters or fewer"),
  next_follow_up: text(10).refine((v) => v === null || z.iso.date().safeParse(v).success, "Enter a valid follow-up date"),
  owner_id: id,
  notes: text(5000),
});

export const companySchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(160, "Name must be 160 characters or fewer"),
  kind: z.enum(COMPANY_KINDS, "Choose a type"),
  website: link,
  location: text(120),
  notes: text(5000),
});

/** Dates and times from a form are ISO strings by the time they reach these schemas. */
export const when = text(40).refine((v) => v === null || !Number.isNaN(Date.parse(v)), "Enter a valid date and time");

export const taskSchema = z.object({
  title: z.string().trim().min(1, "Enter what needs doing").max(200, "Must be 200 characters or fewer"),
  due_at: when,
  assignee_id: id,
  contact_id: id,
  company_id: id,
});

export const activitySchema = z.object({
  kind: z.enum(ACTIVITY_KINDS, "Choose a type"),
  summary: z.string().trim().min(1, "Enter what happened").max(5000, "Must be 5000 characters or fewer"),
  occurred_at: when,
  contact_id: id,
  company_id: id,
});

export type DueState = "done" | "overdue" | "today" | "later";
/** Compares calendar days and times in the visitor's time zone. */
export function dueState(task: { due_at: string | null; completed_at: string | null }, now: Date, timeZone: string): DueState {
  if (task.completed_at) return "done";
  if (!task.due_at) return "later";
  const due = new Date(task.due_at);
  if (dayKey(due, timeZone) === dayKey(now, timeZone)) return "today";
  return due < now ? "overdue" : "later";
}

export function formatWhen(value: string, timeZone: string, withTime = true): string {
  const d = new Date(value);
  return d.toLocaleString("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}
/** A calendar day such as 2026-12-24, which has no time zone. */
export const formatDay = (day: string) => formatWhen(`${day}T00:00:00Z`, "UTC", false);

/** Text for a PostgREST ilike filter: characters with a meaning there become spaces. */
export const searchTerm = (q: string) => q.replace(/[%_\\,()"*:]/g, " ").trim().slice(0, 100);

export const emailKey = (email: string | null) => email?.trim().toLowerCase() || null;
/** Must match phone_key in the database. */
export function phoneKey(phone: string | null): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 7 ? digits.slice(-10) : null;
}

// ---- import -------------------------------------------------------------------------------------------------------
export const MAX_IMPORT_ROWS = 500;

const COLUMNS: Record<string, string> = {
  name: "full_name", "full name": "full_name", contact: "full_name", "contact name": "full_name",
  "first name": "first", "last name": "last",
  company: "company_name", "company name": "company_name", organization: "company_name",
  title: "title", "job title": "title", position: "title",
  email: "email", "email address": "email", "e-mail": "email",
  phone: "phone", "phone number": "phone", mobile: "phone",
  linkedin: "linkedin_url", "linkedin url": "linkedin_url", url: "linkedin_url",
  type: "contact_type", source: "source", tags: "tags", notes: "notes",
};

export type ImportRow = { line: number; name: string; contact: z.output<typeof contactSchema> };
export type Skipped = { line: number; name: string; reason: string };

/** Reads a CSV of contacts. Rows that cannot be used are returned with the reason, never dropped silently. */
export function readContactsCsv(csv: string): { error: string } | { rows: ImportRow[]; skipped: Skipped[]; ignored: string[] } {
  const [header, ...lines] = parseCsv(csv);
  if (!header) return { error: "The file is empty." };
  const fields = header.map((h) => COLUMNS[h.trim().toLowerCase()]);
  if (!fields.includes("full_name") && !fields.includes("first")) return { error: 'The first row needs a "Name" column.' };
  const twice = fields.find((f, i) => f && fields.indexOf(f) !== i);
  if (twice) return { error: `Two columns hold the same detail: ${header.filter((_, i) => fields[i] === twice).join(" and ")}. Remove one.` };
  if (!lines.length) return { error: "The file has no contacts below the first row." };
  if (lines.length > MAX_IMPORT_ROWS) return { error: `This file has ${lines.length} contacts. Import up to ${MAX_IMPORT_ROWS} at a time.` };

  const rows: ImportRow[] = [];
  const skipped: Skipped[] = [];
  const seen = new Map<string, number>();
  lines.forEach((cells, i) => {
    const line = i + 2;
    const raw: Record<string, string> = {};
    fields.forEach((f, c) => {
      if (f) raw[f] = cells[c] ?? "";
    });
    raw.full_name ??= `${raw.first ?? ""} ${raw.last ?? ""}`;
    raw.contact_type = raw.contact_type?.trim().toLowerCase() ?? "";
    const name = raw.full_name.trim();
    const parsed = contactSchema.safeParse(raw);
    if (!parsed.success) return void skipped.push({ line, name, reason: parsed.error.issues[0]?.message ?? "Not valid" });
    const keys = [emailKey(parsed.data.email), phoneKey(parsed.data.phone)].filter((k) => k !== null);
    const earlier = keys.map((k) => seen.get(k)).find((l) => l !== undefined);
    if (earlier) return void skipped.push({ line, name, reason: `Same email or phone as row ${earlier}` });
    for (const k of keys) seen.set(k, line);
    rows.push({ line, name, contact: parsed.data });
  });
  return { rows, skipped, ignored: header.filter((h, i) => h.trim() && !fields[i]) };
}

// ---- export -------------------------------------------------------------------------------------------------------
export type ExportContact = Record<"full_name" | "title" | "email" | "phone" | "linkedin_url" | "contact_type" | "source" | "notes", string | null> & {
  tags: string[];
  company: { name: string } | null;
};

/** Contacts as a CSV that readContactsCsv can read back. Starts with a UTF-8 mark, so that Excel shows accents correctly. */
export function contactsToCsv(contacts: ExportContact[]): string {
  const header = ["Name", "Company", "Title", "Email", "Phone", "LinkedIn", "Type", "Source", "Tags", "Notes"];
  const rows = contacts.map((c) => [
    c.full_name, c.company?.name ?? null, c.title, c.email, c.phone, c.linkedin_url, c.contact_type, c.source, c.tags.join(", "), c.notes,
  ]);
  return `\uFEFF${toCsv([header, ...rows])}`;
}
