import { CLOSED_STATUSES, SENT_TO_CLIENT, type SubmissionStatus } from "@/lib/domain";
import type { SubmissionListRow } from "@/lib/types";

// "Was I already submitted?": all submissions to one client, or for one reference ID, across every job. No I/O here.

/** What the answer needs, for the select of submission_list. */
export const SUBMITTED_ROW =
  "id, job_id, job_title, company_name, reference_id, vendor_id, vendor_name, recruiter_name, status, pipeline_stage, rate, rate_unit, submitted_at, created_at";
export type SubmittedRow = Pick<
  SubmissionListRow,
  | "id" | "job_id" | "job_title" | "company_name" | "reference_id" | "vendor_id" | "vendor_name" | "recruiter_name" | "status" | "pipeline_stage"
  | "rate" | "rate_unit" | "submitted_at" | "created_at"
>;

/** As an or() condition of a query: the same as sentState() === "sent". */
export const WAS_SENT = `submitted_at.not.is.null,status.in.(${[...SENT_TO_CLIENT].join(",")})`;

/** "unknown": closed without a date. It may have been sent or not, so never say either. Older sent records can lack the date too. */
export function sentState(s: { status: SubmissionStatus; submitted_at: string | null }): "sent" | "unknown" | "unsent" {
  if (s.submitted_at || SENT_TO_CLIENT.has(s.status)) return "sent";
  return CLOSED_STATUSES.includes(s.status) ? "unknown" : "unsent";
}

const plain = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFKC").toLowerCase().trim();
const LEGAL = /[,. ]+(inc|incorporated|llc|llp|lp|ltd|limited|corp|corporation|co|company|plc)\.?$/;

/**
 * The words that name a client, without what differs between two ways to write it: "The Example Labs Co., Ltd." and "example labs", "P&G" and
 * "P & G", "Smith and Jones" and "Smith & Jones". Signs at the end of a word stay: C++ is not C#.
 */
function clientWords(name: string): string[] {
  let rest = plain(name).replace(/^the +/, "");
  while (LEGAL.test(rest)) rest = rest.replace(LEGAL, "");
  const words = rest.match(/[\p{L}\p{N}\p{M}]+([+#]+(?![\p{L}\p{N}]))?/gu) ?? [];
  return words.filter((w, i) => i === 0 || w !== "and"); // "AND Example" is a name of its own
}
/** Wider than company_key() in the database: here a person looks at every match, and nothing is merged. Empty: no name to compare. */
export const clientKey = (name: string | null) => clientWords(name ?? "").join("");

/** "REQ-123" and "req 123". One of a single sign or two counts only as it is written. */
export function referenceKey(reference: string | null): string {
  const key = plain(reference ?? "").replace(/[^\p{L}\p{N}\p{M}]+/gu, "");
  return key.length >= 3 ? key : plain(reference ?? "");
}

/** Without signs, and without a stray "and" in front: "and Jones" still finds "Smith and Jones". */
const bare = (words: string[]) => words.slice(words.length > 1 && words[0] === "and" ? 1 : 0).map((w) => w.replace(/[+#]+$/, ""));
/** All that words one after the other make together: "wells", "wellsfargo", "fargo". */
const joins = (words: string[]) => new Set(words.flatMap((_, i) => words.slice(i).map((_, j) => words.slice(i, i + j + 1).join(""))));

/**
 * Whether a part of the name is the same, in both directions: "JP Morgan" and "JPMorgan Chase", "Example Labs Dallas" and "Example Labs". Two
 * letters count only as the first word.
 */
function likeClient(typed: string): (name: string | null) => boolean {
  const words = bare(clientWords(typed));
  const key = words.join("");
  const parts = joins(words); // once, not for every row
  return (name) => {
    const saved = bare(clientWords(name ?? ""));
    const other = saved.join("");
    if (!key || !other) return false;
    if (key === other) return true;
    if (key.length < 3 || other.length < 3) return key.length < other.length ? saved[0] === key : words[0] === other;
    return parts.has(other) || saved.some((_, i) => saved.slice(i).join("").startsWith(key));
  };
}
/** "7781", "123" and "REQ-7781 Dallas" for REQ-7781 and REQ-123. A word without a number, such as "REQ", would fit them all. */
function likeReference(typed: string): (reference: string | null) => boolean {
  const key = referenceKey(typed);
  return (reference) => {
    const other = referenceKey(reference);
    if (Math.min(key.length, other.length) >= 4 && (key.includes(other) || other.includes(key))) return true;
    return key.length === 3 && /\d/.test(key) && plain(reference ?? "").split(/[^\p{L}\p{N}\p{M}]+/u).includes(key);
  };
}

export type SubmittedGroup<T> = {
  /** As saved, each way to write it once. Empty: the client is not recorded. */
  names: string[];
  sent: T[];
  unknown: T[];
  unsent: T[];
};
export type SubmittedAnswer<T> = {
  /** What was typed is the name of this client, or the reference ID of these jobs. */
  client: SubmittedGroup<T>[];
  reference: SubmittedGroup<T>[];
  /** Other jobs of the clients that the reference ID led to. */
  sameClient: SubmittedGroup<T>[];
  /** Only a part is the same: the person has to look. */
  similar: SubmittedGroup<T>[];
  /** Sent, and not shown above, but nobody recorded to which client. So any "no" is uncertain. */
  noClient: T[];
  /** Sent through a vendor with this name. */
  through: number;
};

/** The day it was sent, else the day it was added. Times are compared as the text the database gave. */
const when = (s: { submitted_at: string | null; created_at: string }) => s.submitted_at ?? s.created_at;

function groups<T extends SubmittedRow>(rows: T[]): SubmittedGroup<T>[] {
  const found = new Map<string, SubmittedGroup<T>>();
  for (const row of rows.toSorted((a, b) => (when(a) < when(b) ? 1 : when(a) > when(b) ? -1 : 0))) {
    const key = clientKey(row.company_name);
    const group = found.get(key) ?? { names: [], sent: [], unknown: [], unsent: [] };
    if (row.company_name && !group.names.includes(row.company_name)) group.names.push(row.company_name);
    group[sentState(row)].push(row);
    found.set(key, group);
  }
  // Where something was sent comes first.
  return [...found.values()].sort((a, b) => Number(b.sent.length > 0) - Number(a.sent.length > 0));
}

/** Looks at all submissions of the person. Each one is in the answer once, where it says the most. */
export function findSubmitted<T extends SubmittedRow>(rows: T[], typed: string): SubmittedAnswer<T> {
  const [name, reference] = [clientKey(typed), referenceKey(typed)];
  const [alike, alikeReference] = [likeClient(typed), likeReference(typed)];
  const shown = new Set<T>();
  const take = (fits: (row: T) => boolean) => {
    const found = rows.filter((r) => !shown.has(r) && fits(r));
    for (const r of found) shown.add(r);
    return found;
  };
  const byClient = take((r) => name !== "" && clientKey(r.company_name) === name);
  const byReference = take((r) => reference !== "" && referenceKey(r.reference_id) === reference);
  const clients = new Set(byReference.map((r) => clientKey(r.company_name)).filter(Boolean));
  const sameClient = take((r) => clients.has(clientKey(r.company_name)));
  const similar = take((r) => alike(r.company_name) || alikeReference(r.reference_id));
  return {
    client: groups(byClient),
    reference: groups(byReference),
    sameClient: groups(sameClient),
    similar: groups(similar),
    noClient: take((r) => !r.company_name && sentState(r) === "sent"),
    through: rows.filter((r) => name !== "" && clientKey(r.vendor_name) === name && sentState(r) === "sent").length,
  };
}

const sum = <T>(all: SubmittedGroup<T>[], part: "sent" | "unknown" | "unsent") => all.reduce((n, g) => n + g[part].length, 0);
const were = (n: number) => `${n} ${n === 1 ? "submission was" : "submissions were"} sent`;
/** Ends a sentence, also after "Inc." */
const stop = (text: string) => text.replace(/\.?$/, ".");
const namesOf = <T>(all: SubmittedGroup<T>[]) => all.flatMap((g) => (g.names.length ? [g.names.join(" / ")] : []));

/** The first line of the answer. "yes" only for an exact match that was sent. A "no" speaks of the records, never of what happened. */
export function submittedVerdict<T>(a: SubmittedAnswer<T>, typed: string): { sure: "yes" | "maybe" | "no"; text: string } {
  const [client, reference, same, similar] = [a.client, a.reference, a.sameClient, a.similar].map((g) => sum(g, "sent"));
  if (client || reference) {
    const where = [client ? `to ${namesOf(a.client).join(", ")}` : null, reference ? `for the reference ID "${typed}"` : null].filter(Boolean).join(" or ");
    return { sure: "yes", text: stop(`Yes. ${were(client + reference)} ${where}`) };
  }
  const exact = [...a.client, ...a.reference];
  const unclear = sum(exact, "unknown") ? `COSIT cannot tell. Nothing for "${typed}" is recorded as sent, but a closed submission has no date sent.` : null;
  if (same) return { sure: "maybe", text: `${unclear ?? `Not for the reference ID "${typed}", as far as COSIT knows.`} But ${were(same)} to ${namesOf(a.sameClient).join(", ")} for other jobs.` };
  if (similar) {
    const names = namesOf(a.similar.filter((g) => g.sent.length));
    return { sure: "maybe", text: `${stop(`Maybe. ${were(similar)} to ${names.length === 1 ? names[0] : `clients or for reference IDs like "${typed}"`}`)} Check that it is the same one.` };
  }
  if (unclear) return { sure: "maybe", text: unclear };
  const close = [...a.sameClient, ...a.similar];
  if (sum(close, "unknown")) return { sure: "maybe", text: `COSIT cannot tell. Nothing for "${typed}" is recorded as sent, but a closed submission that may be for it has no date sent.` };
  if (exact.length) return { sure: "no", text: `Not sent to "${typed}" yet, as far as COSIT knows.` };
  if (close.length) return { sure: "no", text: `Nothing for "${typed}" is recorded as sent. Check the similar ones below.` };
  return { sure: "no", text: `No submission for "${typed}" is recorded in COSIT.` };
}

/** The address that always answers, also with "no". */
export const submittedHref = (q = "") => `/app/search?${new URLSearchParams({ ask: "submitted", ...(q ? { q } : {}) })}`;
