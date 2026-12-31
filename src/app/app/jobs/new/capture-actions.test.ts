import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/auth";
import { fetchPage, type PageFailure } from "@/lib/link-reader/fetch-page";
import { logError } from "@/lib/log";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/link-reader/fetch-page", () => ({ fetchPage: vi.fn() }));
const { readLink, readText } = await import("./capture-actions");

const LINK = "https://jobs.example.org/1";
const posting = (data: object) => `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", ...data })}</script>`;
let steps: string[];
let allowed: { data: unknown; error: { code: string; message: string } | null };

beforeEach(() => {
  vi.mocked(logError).mockClear();
  steps = [];
  allowed = { data: true, error: null };
  // Only rpc: reading anything into a table would fail here.
  vi.mocked(requireUser).mockResolvedValue({ supabase: { rpc: async (name: string) => (steps.push(name), allowed) }, user: { id: "u1" } } as never);
  vi.mocked(fetchPage).mockReset().mockImplementation(async (url) => (steps.push("fetch"), { html: posting({ title: "Data Engineer", description: "Requirements<br>Python" }), url }));
});

describe("readLink", () => {
  it("counts the reading first, and says what was found and what not", async () => {
    const answer = await readLink(` ${LINK} `);
    expect(steps).toEqual(["take_link_read", "fetch"]);
    expect(answer).toMatchObject({ draft: { title: "Data Engineer", source_url: LINK, skills: ["Python"] }, found: ["title", "required skills", "description"] });
    expect(answer).toHaveProperty("notFound", expect.arrayContaining(["company", "reference ID", "pay"]));
  });

  it("does not open a page when the limit is reached or cannot be checked", async () => {
    allowed = { data: false, error: null };
    expect(await readLink(LINK)).toMatchObject({ error: expect.stringContaining("Try again in an hour") });
    allowed = { data: null, error: { code: "57014", message: "x" } };
    expect(await readLink(LINK)).toMatchObject({ error: "We couldn't open this link. Try again, or paste the text." });
    expect(fetchPage).not.toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(logError).mock.calls)).not.toContain("example.org");
  });

  it("refuses an address without opening it or counting it", async () => {
    for (const [link, error, field] of [
      ["jobs.example.org", "Enter a full link that starts with https://", "link"],
      ["http://jobs.example.org/1", "Enter a full link that starts with https://", "link"],
      ["https://127.0.0.1/", "We couldn't open this link. Try again, or paste the text.", "text"],
      ["https://www.linkedin.com/jobs/1", "This site does not let COSIT read the posting. Open it, copy the text and paste it here.", "text"],
    ])
      expect(await readLink(link!)).toEqual({ error, field });
    expect(await readLink(null as never)).toHaveProperty("error"); // anything can be sent to an action
    expect(steps).toEqual([]);
  });

  it("gives one of the fixed messages for every failure", async () => {
    const not = { allowed: /^This site does not let COSIT/, opened: /^We couldn't open this link/, job: /^We found no job on that page/ };
    const all: Record<PageFailure, RegExp> = { blocked: not.allowed, robots: not.allowed, login: not.allowed, not_a_page: not.job, too_large: not.opened, too_slow: not.opened, unreachable: not.opened };
    for (const [failed, message] of Object.entries(all)) {
      vi.mocked(fetchPage).mockResolvedValueOnce({ failed: failed as PageFailure });
      expect(await readLink(LINK), failed).toEqual({ error: expect.stringMatching(message), field: "text" });
    }
    for (const html of ["", posting({ title: "A" }) + posting({ title: "B" })]) {
      vi.mocked(fetchPage).mockResolvedValueOnce({ html, url: new URL(LINK) });
      expect(await readLink(LINK)).toEqual({ error: expect.stringMatching(not.job), field: "text" });
    }
  });
});

describe("two links at once", () => {
  it("reads one of a person at a time, and does not count the one it turns away", async () => {
    let finish = () => {};
    vi.mocked(fetchPage).mockImplementationOnce((url) => new Promise((done) => (finish = () => done({ html: posting({ title: "A" }), url }))));
    const first = readLink(LINK);
    await vi.waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(1));
    expect(await readLink(LINK)).toEqual({ error: expect.stringMatching(/busy.*Try again, or paste the text/), field: "text" });
    expect(steps).toEqual(["take_link_read"]);
    vi.mocked(requireUser).mockResolvedValueOnce({ supabase: { rpc: async () => allowed }, user: { id: "u2" } } as never);
    expect(await readLink(LINK)).toHaveProperty("draft"); // someone else is not held up
    finish();
    expect(await first).toHaveProperty("draft");
    vi.mocked(fetchPage).mockRejectedValueOnce(new Error("bug"));
    await expect(readLink(LINK)).rejects.toThrow("bug");
    expect(await readLink(LINK)).toHaveProperty("draft"); // the place is free again, also after an error
  });
});

describe("readText", () => {
  it("reads skills and years for the form, and guesses no title", async () => {
    const answer = await readText("Requirements\r\n5+ years of experience with Python\r\nNice to have\r\nGo, Rust");
    expect(answer).toMatchObject({ draft: { description: expect.not.stringContaining("\r"), skills: ["Python"], min_years: "5" }, found: ["required skills", "preferred skills", "years of experience", "description"] });
    expect(answer).toHaveProperty("missing", expect.arrayContaining(["title", "company_name"]));
    expect(steps).toEqual([]);
  });
  it("says what is wrong with an empty or a too long text", async () => {
    expect(await readText("  ")).toEqual({ error: "Add a link or paste the text.", field: "text" });
    expect(await readText("x".repeat(20_001))).toEqual({ error: expect.stringContaining("20,000 characters"), field: "text" });
  });
});
