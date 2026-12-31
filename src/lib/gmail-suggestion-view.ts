import type { Suggestion } from "@/lib/recruiters";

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
    b.lastAt.localeCompare(a.lastAt) || a.email.localeCompare(b.email));
}
