"use server";

import { requireUser } from "@/lib/auth";
import { understand } from "@/lib/job-score";
import { checkAddress } from "@/lib/link-reader/address";
import { fetchPage, type PageFailure } from "@/lib/link-reader/fetch-page";
import { PART_LABEL, readPosting, type DraftPart, type JobDraft } from "@/lib/link-reader/posting";
import { logError } from "@/lib/log";

// Reads a posting so that the person can check it. Nothing here saves a job, a company or a skill: only createJob() does, with what the
// form says. The person sees one of the messages below and never the reason of the server, so that nobody can explore networks with it.
// Never log the address.

export type Reading = {
  draft: Partial<JobDraft>;
  /** Parts that the posting does not state. */
  missing: DraftPart[];
  /** The same in words. */
  found: string[];
  notFound: string[];
};
/** `field`: where the person can go on. */
export type Unread = { error: string; field: "link" | "text" };

const NOT_ALLOWED = "This site does not let COSIT read the posting. Open it, copy the text and paste it here.";
const NOT_OPENED = "We couldn't open this link. Try again, or paste the text.";
const NO_JOB = "We found no job on that page. Paste the text, or fill in the form yourself.";
const NO_ADDRESS = "Enter a full link that starts with https://";
const TOO_MANY = "You have read many links in a short time. Try again in an hour, or paste the text.";
const BUSY = "COSIT is busy reading another link of yours. Try again, or paste the text.";
const FAILED: Record<PageFailure, string> = {
  blocked: NOT_ALLOWED, robots: NOT_ALLOWED, login: NOT_ALLOWED, not_a_page: NO_JOB, too_large: NOT_OPENED, too_slow: NOT_OPENED, unreachable: NOT_OPENED,
};
/** Who is reading a link right now, so that one person cannot take every place of this server. */
const readers = new Set<string>();
const MAX_TEXT = 20_000; // what a job can hold

const unread = (error: string, field: Unread["field"] = "text"): Unread => ({ error, field });

function reading(draft: Partial<JobDraft>): Reading {
  const parts = Object.keys(PART_LABEL) as DraftPart[];
  const missing = parts.filter((p) => draft[p] === undefined);
  return { draft, missing, found: parts.filter((p) => !missing.includes(p)).map((p) => PART_LABEL[p]), notFound: missing.map((p) => PART_LABEL[p]) };
}

export async function readLink(link: string): Promise<Reading | Unread> {
  const { supabase, user } = await requireUser();
  const address = checkAddress(typeof link === "string" ? link : "");
  if ("refused" in address) {
    if (address.refused === "unsupported_site") return unread(NOT_ALLOWED);
    return address.refused === "not_public" ? unread(NOT_OPENED) : unread(NO_ADDRESS, "link");
  }
  // Turned away before it is counted, because nothing is read.
  if (readers.has(user.id)) return unread(BUSY);
  readers.add(user.id);
  try {
    const allowed = await supabase.rpc("take_link_read");
    if (allowed.error) {
      logError("personal records", allowed.error);
      return unread(NOT_OPENED);
    }
    if (allowed.data !== true) return unread(TOO_MANY);
    const page = await fetchPage(address.url);
    if ("failed" in page) return unread(FAILED[page.failed]);
    const { fields, found } = readPosting(page.html, page.url);
    if (found === "none" || found === "several") return unread(NO_JOB);
    return reading(fields);
  } finally {
    readers.delete(user.id);
  }
}

export async function readText(text: string): Promise<Reading | Unread> {
  await requireUser();
  const description = typeof text === "string" ? text.replace(/\r\n/g, "\n").trim() : "";
  if (!description) return unread("Add a link or paste the text.");
  if (description.length > MAX_TEXT) return unread("This text is longer than 20,000 characters. Paste only the part about the job.");
  const { required, preferred, years } = understand(description);
  return reading({
    description,
    ...(required.length ? { skills: required } : {}),
    ...(preferred.length ? { preferred_skills: preferred } : {}),
    ...(years === null ? {} : { min_years: String(years) }),
  });
}
