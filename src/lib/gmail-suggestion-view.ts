import { samePerson, type SavedContact } from "@/lib/recruiters";
import type { CompanySource, ExclusionReason, SenderKind, Suggestion, TitleSource } from "@/lib/recruiters";

export type SuggestionKind = "all" | "recruiter" | "potential" | "unknown";
export type SuggestionOrder = "recent" | "recruiters";
export type SuggestionView = { query: string; kind: SuggestionKind; order: SuggestionOrder };
type Searchable = Pick<Suggestion, "email" | "name" | "title" | "company" | "kind" | "lastAt">;

export const DEFAULT_SUGGESTION_VIEW: SuggestionView = { query: "", kind: "all", order: "recent" };
const ORDER = { recruiter: 0, potential: 1, unknown: 2, automated: 3, transactional: 3, google_voice: 3 };

/** Work only with the suggestions already returned by the server. Never search or reread Gmail. */
export function matchesSuggestion(s: Searchable, view: Pick<SuggestionView, "query" | "kind">): boolean {
  if (view.kind !== "all" && s.kind !== view.kind) return false;
  const terms = view.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const fields = [s.name, s.email, s.company, s.title].map((value) => value?.toLowerCase() ?? "");
  return terms.every((term) => fields.some((field) => field.includes(term)));
}

export function orderSuggestions<T extends Searchable>(rows: readonly T[], order: SuggestionOrder): T[] {
  return [...rows].sort((a, b) =>
    (order === "recruiters" ? ORDER[a.kind] - ORDER[b.kind] : 0) ||
    b.lastAt.localeCompare(a.lastAt) || ORDER[a.kind] - ORDER[b.kind] || a.email.localeCompare(b.email));
}

/** Rows that no check updated since then are neither shown nor kept. */
export const keptSince = (now = Date.now()) => new Date(now - 90 * 86_400_000).toISOString();

/** A row of gmail_suggestions. */
export type StoredSuggestion = {
  email: string; sender_name: string | null; kind: SenderKind; exclusion_reason: ExclusionReason | null; confidence: number; full_name: string | null;
  title: string | null; title_source: TitleSource | null; company: string | null; company_source: CompanySource | null; phone: string | null; processed_at: string;
};
export const STORED_SUGGESTION = "email, sender_name, kind, exclusion_reason, confidence, full_name, title, title_source, company, company_source, phone, processed_at";

export const toSuggestion = (r: StoredSuggestion): Suggestion => ({
  email: r.email, senderName: r.sender_name ?? "", kind: r.kind, exclusion: r.exclusion_reason, confidence: r.confidence, name: r.full_name, title: r.title, titleSource: r.title_source,
  company: r.company, companySource: r.company_source, phone: r.phone, count: 0, lastAt: r.processed_at, lastSubject: "", youReplied: false, unread: false,
});

export const toStored = (s: Suggestion, processed_at: string): StoredSuggestion => ({
  email: s.email, sender_name: s.senderName || null, kind: s.kind, exclusion_reason: s.exclusion, confidence: s.confidence, full_name: s.name,
  title: s.title, title_source: s.titleSource, company: s.company, company_source: s.companySource, phone: s.phone, processed_at,
});

/** The people that earlier checks found and who are no contacts yet. */
export function fromStored(rows: StoredSuggestion[], contacts: SavedContact[]): Suggestion[] {
  const saved = new Set(contacts.map((c) => c.email?.trim().toLowerCase()));
  return rows
    .filter((r) => !r.exclusion_reason && !saved.has(r.email.toLowerCase()))
    .map(toSuggestion)
    .filter((s) => !contacts.some((c) => samePerson(s, { name: c.full_name, email: c.email, phone: c.phone })));
}
