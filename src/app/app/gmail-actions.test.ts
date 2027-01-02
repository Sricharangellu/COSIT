import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "America/Chicago" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
const { requireUser } = await import("@/lib/auth");
const { encryptToken } = await import("@/lib/gmail");
const { loadSuggestions, saveSuggestedContact, syncGmail } = await import("./gmail-actions");

const ME = "ann@test.invalid";
const DAY = 86_400_000;
const NOW = Date.parse("2026-12-29T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * DAY).toISOString();

// ---------------------------------------------------------------------------
// A small Gmail behind fetch: it searches by from, to, cc and after, lists the newest first, and answers in pages.
// ---------------------------------------------------------------------------
type Mail = { id: string; from: string; to: string; cc?: string; subject?: string; at: number; text?: string; bulk?: boolean };
let mailbox: Mail[];
let read: string[];
/** Emails whose text was opened. */
let opened: string[];
let searches: string[];
/** Gmail lists the newest first, but nothing may depend on it. */
let listOrder: (a: Mail, b: Mail) => number;
/** An answer Gmail gives instead of the usual one, for a call this matches. */
let gmailFails: (url: URL) => Response | null;

function matches(mail: Mail, q: string) {
  const after = /after:(\d+)/.exec(q);
  if (after && mail.at / 1000 <= Number(after[1])) return false;
  const before = /before:(\d+)/.exec(q);
  if (before && mail.at / 1000 >= Number(before[1])) return false;
  const terms = [...q.matchAll(/(from|to|cc):\(([^)]*)\)/g)].map((m) => ({
    either: m.index > q.indexOf("{") && m.index < q.indexOf("}"),
    hit: m[2]!.split(" OR ").some((a) => (mail[m[1] as "from" | "to" | "cc"] ?? "").includes(a)),
  }));
  const either = terms.filter((t) => t.either);
  return terms.every((t) => t.either || t.hit) && (!either.length || either.some((t) => t.hit));
}

async function google(input: string) {
  const url = new URL(input);
  const failed = gmailFails(url);
  if (failed) return failed;
  if (url.pathname === "/token") return Response.json({ access_token: "access" });
  const id = /messages\/(.+)$/.exec(url.pathname)?.[1];
  if (id) {
    const m = mailbox.find((x) => x.id === id)!;
    if (url.searchParams.get("format") === "full") {
      opened.push(id);
      return Response.json({ id, payload: { mimeType: "text/plain", body: { data: Buffer.from(m.text ?? "Hello").toString("base64url") } } });
    }
    expect(url.searchParams.get("format")).toBe("metadata");
    read.push(id);
    const headers = [["From", m.from], ["To", m.to], ["Cc", m.cc ?? ""], ["Subject", m.subject ?? "Hello"], ...(m.bulk ? [["List-Unsubscribe", "<mailto:x>"]] : [])].map(([name, value]) => ({ name, value }));
    return Response.json({ id, threadId: `t-${id}`, internalDate: String(m.at), payload: { headers } });
  }
  const q = url.searchParams.get("q")!;
  searches.push(q);
  const found = mailbox.filter((m) => matches(m, q)).sort(listOrder);
  const start = Number(url.searchParams.get("pageToken") ?? 0);
  const end = start + Number(url.searchParams.get("maxResults"));
  return Response.json({ messages: found.slice(start, end).map((m) => ({ id: m.id })), ...(end < found.length ? { nextPageToken: String(end) } : {}) });
}

// ---------------------------------------------------------------------------
// A small database with the calls these actions use.
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;
let db: Record<"gmail_connections" | "contacts" | "companies" | "activities" | "gmail_suggestions" | "page_filters", Row[]>;
/** Names a call that the database refuses, such as "activities upsert". */
let refuses: (call: string) => boolean;
let nextId = 0;

/** As Postgres reads an ilike pattern. */
const ilike = (pattern: string) =>
  new RegExp(`^${pattern.replace(/\\(.)|([%_])|([^\w\s])/g, (_, literal, wild, other) => (wild === "%" ? ".*" : wild ? "." : `\\${literal ?? other}`))}$`, "i");

function from(table: keyof typeof db) {
  let action = "select";
  let values: Row[] = [];
  let range: [number, number] = [0, 999];
  let one = false;
  let keepOld = false;
  let emptyFirst = "";
  const tests: ((r: Row) => boolean)[] = [];
  const run = () => {
    if (refuses(`${table} ${action}`)) return { data: null, error: { code: "57014", message: "refused by the test" } };
    let rows = db[table].filter((r) => tests.every((t) => t(r)));
    if (action === "delete") {
      db[table] = db[table].filter((r) => !rows.includes(r));
      return { data: rows, error: null };
    }
    if (table === "gmail_suggestions" && action === "upsert") {
      if (keepOld) values = values.filter((v) => !db[table].some((r) => r.email === v.email));
      db[table] = [...db[table].filter((r) => !values.some((v) => v.email === r.email)), ...values];
      return { data: null, error: null };
    }
    if (table === "page_filters" && action === "upsert") {
      db[table] = [...db[table].filter((r) => r.page !== values[0]!.page), ...values];
      return { data: null, error: null };
    }
    if (action === "insert" || action === "upsert") {
      rows = values
        .filter((v) => action === "insert" || !db[table].some((r) => r.external_id === v.external_id))
        .map((v) => ({ id: `${table}-${++nextId}`, ...(table === "contacts" ? { gmail_read_at: null } : {}), ...v }));
      db[table].push(...rows);
    }
    if (action === "update") rows.forEach((r) => Object.assign(r, values[0]));
    if (emptyFirst) rows = rows.toSorted((a, b) => Number(a[emptyFirst] != null) - Number(b[emptyFirst] != null));
    rows = rows.slice(range[0], range[1] + 1).map((r) => ({ ...r }));
    return { data: one ? (rows[0] ?? null) : rows, error: null };
  };
  const query = {
    select: () => query,
    order: (k: string, o?: { nullsFirst?: boolean }) => ((emptyFirst = o?.nullsFirst ? k : emptyFirst), query),
    returns: () => query,
    limit: () => query,
    range: (a: number, b: number) => ((range = [a, b]), query),
    eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), query),
    lt: (k: string, v: string) => (tests.push((r) => String(r[k]) < v), query),
    delete: () => ((action = "delete"), query),
    is: (k: string, v: null) => (tests.push((r) => (r[k] ?? null) === v), query),
    // Only "empty or earlier than".
    or: (v: string) => {
      const [, k, before] = /^(\w+)\.is\.null,\w+\.lt\.(.+)$/.exec(v)!;
      tests.push((r) => r[k!] == null || String(r[k!]) < before!);
      return query;
    },
    in: (k: string, v: unknown[]) => (tests.push((r) => v.includes(r[k])), query),
    not: (k: string) => (tests.push((r) => r[k] != null), query),
    ilike: (k: string, v: string) => (tests.push((r) => ilike(v).test(String(r[k]))), query),
    insert: (v: Row) => ((action = "insert"), (values = [v]), query),
    upsert: (v: Row | Row[], o?: { ignoreDuplicates?: boolean }) => ((action = "upsert"), (values = [v].flat()), (keepOld = o?.ignoreDuplicates ?? false), query),
    update: (v: Row) => ((action = "update"), (values = [v]), query),
    single: () => ((one = true), query),
    maybeSingle: () => ((one = true), query),
    then: (done: (r: unknown) => void) => done(run()),
  };
  return query;
}

const contact = (id: string, email: string, readAt: string | null = null): Row => ({ id, email, full_name: id, company_id: null, user_id: "u1", gmail_read_at: readAt });
/** What the database trigger does as well. */
const changeAddress = (c: Row, email: string) => Object.assign(c, { email, gmail_read_at: null });
const logCall = (contactId: string) => db.activities.push({ id: "call", kind: "call", contact_id: contactId, user_id: "u1", external_id: null });
/** Emails from one person, one every few minutes, the newest `newest` days ago. */
const mails = (count: number, from: string, newest = 2, prefix = from[0]): Mail[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, from, to: ME, at: NOW - newest * DAY - i * 300_000 }));
const connection = () => db.gmail_connections[0]!;
const logged = () => db.activities.map((a) => a.external_id);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubEnv("GOOGLE_CLIENT_ID", "id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  vi.stubEnv("GMAIL_TOKEN_KEY", Buffer.alloc(32, 1).toString("base64"));
  vi.stubGlobal("fetch", vi.fn(google));
  mailbox = [];
  read = [];
  opened = [];
  searches = [];
  listOrder = (a, b) => b.at - a.at;
  gmailFails = () => null;
  refuses = () => false;
  db = {
    gmail_connections: [{ user_id: "u1", google_email: ME, refresh_token_enc: encryptToken("token"), last_synced_at: null, last_error: null }],
    contacts: [contact("Rita", "rita@test.invalid")],
    companies: [],
    activities: [],
    gmail_suggestions: [],
    page_filters: [],
  };
  vi.mocked(requireUser).mockResolvedValue({ supabase: { from }, user: { id: "u1" } } as never);
});

describe("syncGmail", () => {
  it("logs emails in both directions once, and nothing from strangers", async () => {
    mailbox = [
      { id: "in", from: "Rita <rita@test.invalid>", to: ME, at: NOW - DAY },
      { id: "out", from: ME, to: "x@test.invalid", cc: "rita@test.invalid", at: NOW - 2 * DAY },
      { id: "stranger", from: "x@test.invalid", to: ME, cc: "rita@test.invalid", at: NOW - DAY },
    ];
    expect(await syncGmail()).toEqual({ ok: true, message: "2 new emails logged." });
    expect(logged().sort()).toEqual(["gmail:in", "gmail:out"]);
    expect(connection().last_synced_at).toBe(new Date(NOW).toISOString());
    expect(await syncGmail()).toEqual({ ok: true, message: "0 new emails logged." });
  });

  it("says so when nothing is found", async () => {
    expect(await syncGmail()).toEqual({ ok: true, message: "0 new emails logged." });
    expect(connection().last_synced_at).not.toBeNull();
  });

  it("finishes with exactly 200 emails", async () => {
    mailbox = mails(200, "rita@test.invalid");
    expect(await syncGmail()).toEqual({ ok: true, message: "200 new emails logged." });
    expect(read).toHaveLength(200);
    expect(connection().last_synced_at).not.toBeNull();
  });

  it("continues over several presses with more than 200, for every contact", async () => {
    db.contacts = Array.from({ length: 25 }, (_, i) => contact(`c${i}`, `c${i}@test.invalid`));
    mailbox = [...mails(420, "c0@test.invalid"), ...mails(30, "c24@test.invalid", 2, "last")];
    const more = { ok: true, message: "200 new emails logged. Not everything is read yet. Press Sync now again in a minute to continue." };
    expect(await syncGmail()).toEqual(more);
    expect(connection().last_synced_at).toBeNull();
    expect((await syncGmail()).message).toMatch(/^210 .*Not everything/); // 30 of the contact who waited longest, then the first again
    expect(connection().last_synced_at).toBeNull();
    expect(await syncGmail()).toEqual({ ok: true, message: "40 new emails logged." });
    expect(connection().last_synced_at).not.toBeNull();
    expect(new Set(logged()).size).toBe(450);
    expect(read).toHaveLength(450); // none was read twice
  });

  it("stops in time when Gmail is slow, and continues at the next press", async () => {
    mailbox = mails(150, "rita@test.invalid");
    gmailFails = (url) => {
      if (/messages\/./.test(url.pathname)) vi.setSystemTime(Date.now() + 210);
      return null;
    };
    expect(await syncGmail()).toEqual({ ok: true, message: "100 new emails logged. Not everything is read yet. Press Sync now again in a minute to continue." });
    expect(connection().last_synced_at).toBeNull();
    expect(await syncGmail()).toEqual({ ok: true, message: "50 new emails logged." });
  });

  const limits: [string, () => Response][] = [
    ["429", () => new Response("", { status: 429 })],
    ["403 rateLimitExceeded", () => Response.json({ error: { code: 403, errors: [{ reason: "rateLimitExceeded" }] } }, { status: 403 })],
    ["403 userRateLimitExceeded", () => Response.json({ error: { code: 403, errors: [{ reason: "userRateLimitExceeded" }] } }, { status: 403 })],
  ];
  it.each(limits)("keeps what it read when Google's limit per minute is reached halfway (%s)", async (_, answer) => {
    connection().last_synced_at = daysAgo(3);
    mailbox = mails(100, "rita@test.invalid");
    gmailFails = (url) => (/messages\/./.test(url.pathname) && read.length >= 50 ? answer() : null);
    expect(await syncGmail()).toEqual({ ok: true, message: "40 new emails logged. Not everything is read yet. Press Sync now again in a minute to continue." });
    expect(connection()).toMatchObject({ last_synced_at: daysAgo(3), last_error: null });
    gmailFails = () => null;
    expect(await syncGmail()).toEqual({ ok: true, message: "60 new emails logged." });
    expect(connection().last_synced_at).not.toBe(daysAgo(3));
  });

  it.each([["search", /messages$/], ["first batch", /messages\/./]])("asks to continue later when the limit is reached at the %s", async (_, call) => {
    mailbox = mails(30, "rita@test.invalid");
    gmailFails = (url) => (call.test(url.pathname) ? new Response("", { status: 429 }) : null);
    expect(await syncGmail()).toEqual({ ok: true, message: "0 new emails logged. Not everything is read yet. Press Sync now again in a minute to continue." });
    expect(connection()).toMatchObject({ last_synced_at: null, last_error: null });
  });

  it("does not show a failure on a mailbox connected meanwhile", async () => {
    gmailFails = (url) => {
      if (url.pathname === "/token") return null;
      connection().google_email = "ann2@test.invalid";
      return new Response("", { status: 401 });
    };
    expect((await syncGmail()).error).toMatch(/^Google access expired/);
    expect(connection().last_error).toBeNull();
  });

  it("does not take another refusal for the limit", async () => {
    gmailFails = (url) => (url.pathname === "/token" ? null : Response.json({ error: { errors: [{ reason: "domainPolicy" }] } }, { status: 403 }));
    expect((await syncGmail()).error).toMatch(/^Gmail didn't respond/);
    expect(connection().last_error).toBe("Last sync failed.");
  });

  it("finishes when more than 200 emails that are never logged come first", async () => {
    mailbox = [
      ...mails(1, "rita@test.invalid", 0),
      ...mails(250, "stranger@test.invalid", 0.01).map((m) => ({ ...m, cc: "rita@test.invalid" })),
    ];
    expect(await syncGmail()).toEqual({ ok: true, message: "0 new emails logged. Not everything is read yet. Press Sync now again in a minute to continue." });
    expect(await syncGmail()).toEqual({ ok: true, message: "1 new email logged." });
  });

  it("does not lose an older email that Gmail lists among the newest", async () => {
    mailbox = mails(300, "rita@test.invalid");
    mailbox[290]!.id = "odd";
    listOrder = (a, b) => (b.id === "odd" ? NOW : b.at) - (a.id === "odd" ? NOW : a.at);
    expect((await syncGmail()).message).toMatch(/Not everything/);
    expect((await syncGmail()).message).not.toMatch(/Not everything/);
    expect(new Set(logged()).size).toBe(300);
    expect(logged()).toContain("gmail:odd");
  });

  it("finishes in any order, also with many emails that are never logged", async () => {
    mailbox = [...mails(500, "stranger@test.invalid", 1).map((m) => ({ ...m, cc: "rita@test.invalid" })), ...mails(3, "rita@test.invalid", 2)];
    const mixed = (m: Mail) => (Number(m.id.slice(1)) * 7919) % 503;
    listOrder = (a, b) => mixed(a) - mixed(b);
    let presses = 1;
    while ((await syncGmail()).message!.includes("Not everything")) expect(++presses).toBeLessThan(30);
    expect(logged()).toHaveLength(3);
  });

  it("keeps its place after a failure, also among emails that are never logged", async () => {
    mailbox = mails(190, "stranger@test.invalid", 5).map((m) => ({ ...m, cc: "rita@test.invalid" }));
    gmailFails = (url) => (/messages\/./.test(url.pathname) && read.length >= 160 ? new Response("", { status: 500 }) : null);
    expect((await syncGmail()).error).toMatch(/^Gmail didn't respond/);
    gmailFails = () => null;
    read = [];
    expect(await syncGmail()).toEqual({ ok: true, message: "0 new emails logged." });
    expect(read.length).toBeLessThanOrEqual(31);
  });

  it("finishes when Google's limit ends every press among emails that are never logged", async () => {
    mailbox = [...mails(500, "stranger@test.invalid", 5).map((m) => ({ ...m, cc: "rita@test.invalid" })), ...mails(1, "rita@test.invalid", 4)];
    gmailFails = () => (read.length >= 120 ? new Response("", { status: 429 }) : null);
    let presses = 1;
    while ((await syncGmail()).message!.includes("Not everything")) {
      expect(++presses).toBeLessThan(10);
      read = [];
    }
    expect(logged()).toEqual(["gmail:r0"]);
  });

  it("marks nothing as read when another mailbox is connected while it runs", async () => {
    mailbox = mails(1, "rita@test.invalid");
    gmailFails = (url) => {
      if (url.pathname.endsWith("/r0")) Object.assign(connection(), { google_email: "ann2@test.invalid" });
      return null;
    };
    expect((await syncGmail()).message).toMatch(/Not everything/);
    expect(db.contacts[0]!.gmail_read_at).toBeNull();
    expect(connection().last_synced_at).toBeNull();
  });

  it("reads something at every press, however slow the search is", async () => {
    mailbox = mails(50, "rita@test.invalid");
    gmailFails = (url) => (url.pathname.endsWith("/messages") && vi.setSystemTime(Date.now() + 25_000), null);
    expect((await syncGmail()).message).toMatch(/^20 new/);
    expect((await syncGmail()).message).toMatch(/^20 new/);
    expect(await syncGmail()).toEqual({ ok: true, message: "10 new emails logged." });
  });

  it("gets through 2,000 contacts with slow searches in several presses of a safe length", async () => {
    db.contacts = Array.from({ length: 2000 }, (_, i) => contact(`c${i}`, `c${i}@test.invalid`));
    mailbox = [0, 700, 1999].flatMap((i) => mails(1, `c${i}@test.invalid`, 5, `p${i}-`));
    gmailFails = (url) => (url.pathname.endsWith("/messages") && vi.setSystemTime(Date.now() + 1500), null);
    for (const day of [1, 2]) {
      let presses = 0;
      for (let done = false; !done; presses++) {
        expect(presses).toBeLessThan(10);
        const start = Date.now();
        done = !(await syncGmail()).message!.includes("Not everything");
        expect(Date.now() - start).toBeLessThan(25_000);
        // Never later than the oldest search of the round.
        if (done) expect(Date.parse(String(connection().last_synced_at))).toBeLessThanOrEqual(start);
        vi.setSystemTime(Date.now() + 60_000);
      }
      expect(logged()).toHaveLength(day === 1 ? 3 : 4);
      if (day === 1) {
        vi.setSystemTime(NOW + 2 * DAY);
        mailbox.push(...mails(1, "c1500@test.invalid", -1, "new"));
      }
    }
  });

  it("does not bring a deleted email back after a call is logged", async () => {
    mailbox = mails(1, "rita@test.invalid", 20);
    await syncGmail();
    db.activities = [];
    logCall("Rita");
    expect(await syncGmail()).toEqual({ ok: true, message: "0 new emails logged." });
    expect(logged()).toEqual([null]);
  });

  it("does not miss an email that arrives while it runs", async () => {
    mailbox = mails(1, "rita@test.invalid");
    gmailFails = (url) => {
      vi.setSystemTime(Date.now() + 5000);
      if (url.pathname.endsWith("/r0")) mailbox.push({ id: "during", from: "rita@test.invalid", to: ME, at: Date.now() });
      return null;
    };
    expect(await syncGmail()).toEqual({ ok: true, message: "1 new email logged." });
    expect(connection().last_synced_at).toBe(new Date(NOW).toISOString()); // the start
    expect(await syncGmail()).toEqual({ ok: true, message: "1 new email logged." });
    expect(logged()).toContain("gmail:during");
  });

  it.each([
    ["added", () => db.contacts.push(contact("Omar", "omar@test.invalid"))],
    ["given another address after emails were logged", () => changeAddress(db.contacts[1]!, "omar@test.invalid")],
  ])("reads 90 days for a contact %s, and one day for the others", async (_, change) => {
    db.contacts.push(contact("Sam", "sam@test.invalid"));
    mailbox = mails(1, "sam@test.invalid", 10);
    await syncGmail();
    change();
    mailbox.push(...mails(1, "omar@test.invalid", 80, "o"), ...mails(1, "omar@test.invalid", 95, "tooold"), ...mails(1, "rita@test.invalid", 50));
    expect(await syncGmail()).toEqual({ ok: true, message: "1 new email logged." });
    expect(logged()).toEqual(["gmail:s0", "gmail:o0"]);
    searches = [];
    await syncGmail();
    expect(searches).toHaveLength(1); // everyone together again, for one day
    expect(Number(/after:(\d+)/.exec(searches[0]!)![1])).toBe((NOW - DAY) / 1000);
  });

  it("finishes a contact added later with more than 200 emails, and leaves the sync time until then", async () => {
    db.contacts = [contact("Rita", "rita@test.invalid", daysAgo(4)), contact("Omar", "omar@test.invalid")];
    connection().last_synced_at = daysAgo(3);
    mailbox = mails(210, "omar@test.invalid", 20);
    expect((await syncGmail()).message).toMatch(/^200 .*Not everything is read yet/);
    expect(connection().last_synced_at).toBe(daysAgo(3));
    expect(await syncGmail()).toEqual({ ok: true, message: "10 new emails logged." });
    expect(connection().last_synced_at).toBe(new Date(NOW).toISOString());
  });

  it("does not miss a contact added, or an address changed, while it runs", async () => {
    db.contacts.push(contact("Sam", "sam@test.invalid"));
    mailbox = [...mails(1, "rita@test.invalid"), ...mails(1, "omar@test.invalid", 50), ...mails(1, "new-sam@test.invalid", 50)];
    gmailFails = (url) => {
      if (url.pathname.endsWith("/r0")) {
        db.contacts.push(contact("Omar", "omar@test.invalid"));
        changeAddress(db.contacts[1]!, "new-sam@test.invalid");
      }
      return null;
    };
    await syncGmail();
    expect(logged()).toEqual(["gmail:r0"]);
    gmailFails = () => null;
    await syncGmail();
    expect(logged().sort()).toEqual(["gmail:n0", "gmail:o0", "gmail:r0"]);
  });

  it("keeps what it saved when Gmail fails halfway, and reads the rest next time", async () => {
    mailbox = mails(150, "rita@test.invalid");
    gmailFails = (url) => (url.pathname.endsWith("/r25") ? new Response("", { status: 500 }) : null);
    expect((await syncGmail()).error).toMatch(/^Gmail didn't respond/);
    expect(logged()).toHaveLength(120);
    expect(connection()).toMatchObject({ last_synced_at: null, last_error: "Last sync failed." });
    gmailFails = () => null;
    expect(await syncGmail()).toEqual({ ok: true, message: "30 new emails logged." });
    expect(connection().last_error).toBeNull();
  });

  it.each([
    ["was withdrawn", () => (gmailFails = (url) => (url.pathname === "/token" ? Response.json({ error: "invalid_grant" }, { status: 400 }) : null))],
    ["has expired", () => (gmailFails = (url) => (url.pathname === "/token" ? null : new Response("", { status: 401 })))],
    ["cannot be decrypted", () => vi.stubEnv("GMAIL_TOKEN_KEY", Buffer.alloc(32, 2).toString("base64"))],
    ["is damaged", () => (connection().refresh_token_enc = "damaged")],
  ])("asks to connect again when access %s", async (_, arrange) => {
    arrange();
    expect(await syncGmail()).toEqual({ error: "Google access expired. Disconnect and connect Gmail again." });
    expect(connection()).toMatchObject({ last_synced_at: null, last_error: "Google access expired. Reconnect Gmail." });
  });

  it("does not blame Gmail when COSIT cannot save the emails", async () => {
    mailbox = mails(1, "rita@test.invalid");
    refuses = (call) => call === "activities upsert";
    expect(await syncGmail()).toEqual({ error: "We couldn't save your emails. Please try again. Reference: abcd1234" });
  });

  it.each(["contacts select", "activities select"])("does not blame Gmail when COSIT cannot read its own data (%s)", async (refused) => {
    mailbox = mails(1, "rita@test.invalid");
    refuses = (call) => call === refused;
    expect(await syncGmail()).toEqual({ error: "We couldn't read your data. Please try again. Reference: abcd1234" });
  });
});

describe("saveSuggestedContact", () => {
  const save = (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ email: "john_doe@test.invalid", full_name: "John", ...fields })) form.set(k, v);
    return saveSuggestedContact({}, form);
  };

  it("saves the person with a new company and 90 days of emails", async () => {
    mailbox = [...mails(2, "john_doe@test.invalid", 80), ...mails(1, "john_doe@test.invalid", 95, "tooold")];
    const result = await save({ company_name: "Acme" });
    expect(result).toEqual({ ok: true, link: `/app/contacts/${db.contacts.at(-1)!.id}`, message: "John saved with 2 emails logged." });
    expect(db.contacts.at(-1)).toMatchObject({ email: "john_doe@test.invalid", company_id: db.companies[0]!.id });
  });

  it("saves the phone number, and no website for an address at gmail.com", async () => {
    await save({ company_name: "Acme", phone: " (555) 010-7150 " });
    expect(db.contacts.at(-1)).toMatchObject({ phone: "(555) 010-7150" });
    expect(db.companies[0]).toMatchObject({ website: "https://test.invalid" });
    await save({ email: "jo@gmail.com", company_name: "Other" });
    expect(db.companies[1]).toMatchObject({ name: "Other", website: null });
    expect(await save({ email: "al@test.invalid", phone: "5".repeat(41) })).toEqual({ error: "The phone number is too long" });
  });

  it("takes the company in use before an archived one of the same name, and says when there is only an archived one", async () => {
    db.companies.push({ id: "old", name: "Acme", kind: "client", archived_at: "2026-01-01" }, { id: "used", name: "Acme", kind: "vendor", archived_at: null });
    expect((await save({ company_name: "acme" })).message).not.toMatch(/archived/);
    expect(db.contacts.at(-1)).toMatchObject({ company_id: "used" });
    db.companies.pop();
    expect(await save({ email: "al@test.invalid", company_name: "acme" })).toMatchObject({ ok: true, message: expect.stringMatching(/ Their company, Acme, is archived and stays so\.$/) });
    expect(db.contacts.at(-1)).toMatchObject({ company_id: "old" });
    expect(db.companies).toHaveLength(1);
  });

  it("takes _ and % literally", async () => {
    db.contacts.push(contact("Other", "john.doe@test.invalid"));
    db.companies.push({ id: "wrong", name: "A1 100 percent" }, { id: "right", name: "a_ 100%" });
    expect((await save({ company_name: "A_ 100%" })).ok).toBe(true);
    expect(db.contacts.at(-1)).toMatchObject({ email: "john_doe@test.invalid", company_id: "right" });
  });

  it("refuses the same address in other capitals", async () => {
    db.contacts.push(contact("John", "John_Doe@test.invalid"));
    expect(await save({})).toEqual({ error: "You already have a contact with that email." });
  });

  it("does not bring a deleted email back at the next sync", async () => {
    mailbox = mails(3, "john_doe@test.invalid", 20);
    expect((await save({})).message).toBe("John saved with 3 emails logged.");
    db.activities.pop();
    expect(await syncGmail()).toEqual({ ok: true, message: "0 new emails logged." });
  });

  it("keeps the contact when Gmail fails, and the next sync logs the emails", async () => {
    connection().last_synced_at = daysAgo(1);
    mailbox = mails(1, "john_doe@test.invalid", 50);
    gmailFails = () => new Response("", { status: 500 });
    const result = await save({});
    expect(result.ok).toBe(true);
    expect(result.message).toBe("John saved. Their emails could not be logged. Press Sync now on your Settings page to try again. Reference: abcd1234");
    gmailFails = () => null;
    expect(await syncGmail()).toEqual({ ok: true, message: "1 new email logged." });
  });

  it("keeps what it read when Google's limit per minute is reached", async () => {
    mailbox = mails(60, "john_doe@test.invalid", 20);
    gmailFails = () => (read.length >= 30 ? new Response("", { status: 429 }) : null);
    expect((await save({})).message).toBe("John saved with 20 emails logged. Not everything is read yet. Press Sync now on your Settings page in a minute to continue.");
    gmailFails = () => null;
    expect(await syncGmail()).toEqual({ ok: true, message: "40 new emails logged." });
  });

  it("says when more than 200 emails remain, and the next sync logs them", async () => {
    connection().last_synced_at = daysAgo(1);
    mailbox = mails(201, "john_doe@test.invalid", 20);
    expect((await save({})).message).toBe("John saved with 200 emails logged. Not everything is read yet. Press Sync now on your Settings page in a minute to continue.");
    expect(await syncGmail()).toEqual({ ok: true, message: "1 new email logged." });
  });
});

describe("emails that stayed with a company after their contact was deleted", () => {
  const at = (id: string) => new Date(mailbox.find((m) => m.id === id)!.at).toISOString();
  const kept = (id: string, contactId: string | null = null) =>
    db.activities.push({ id, kind: "email", external_id: `gmail:${id}`, contact_id: contactId, company_id: "acme", user_id: "u1", occurred_at: at(id) });

  it("belong to the person again when saved from a suggestion", async () => {
    db.contacts = [contact("Sam", "sam@test.invalid", daysAgo(1))];
    mailbox = [...mails(3, "rita@test.invalid", 20), ...mails(1, "someone@test.invalid", 20)];
    ["r0", "r1"].forEach((id) => kept(id));
    kept("r2", "Sam"); // has a contact, so it stays there
    kept("s0"); // from someone else
    const form = new FormData();
    form.set("email", "rita@test.invalid");
    form.set("full_name", "Rita");
    expect((await saveSuggestedContact({}, form)).message).toBe("Rita saved with 2 emails logged.");
    const rita = db.contacts.at(-1)!;
    expect(db.activities.map((a) => a.contact_id)).toEqual([rita.id, rita.id, "Sam", null]);
    expect(db.activities[0]!.company_id).toBe("acme");
    expect(rita.last_contacted_at).toBe(at("r0"));
  });

  it("belong to the person again after a sync, over several presses, without moving the last contact back", async () => {
    mailbox = mails(230, "rita@test.invalid", 20);
    mailbox.forEach((m) => kept(m.id));
    db.contacts[0]!.last_contacted_at = daysAgo(1);
    expect((await syncGmail()).message).toMatch(/^200 .*Not everything/);
    expect(await syncGmail()).toEqual({ ok: true, message: "30 new emails logged." });
    expect(db.activities.every((a) => a.contact_id === "Rita")).toBe(true);
    expect(db.activities).toHaveLength(230);
    expect(db.contacts[0]!.last_contacted_at).toBe(daysAgo(1));
  });
});

describe("loadSuggestions", () => {
  it("asks to wait when Google's limit per minute is reached", async () => {
    mailbox = mails(60, "omar@acme.invalid");
    gmailFails = () => (read.length >= 30 ? new Response("", { status: 429 }) : null);
    expect(await loadSuggestions("last:30")).toEqual({ ok: false, error: "Google limits how much COSIT can read per minute. Wait a minute, then try again." });
    expect(connection().last_scanned_at).toBeUndefined();
  });

  it("suggests people who are not contacts yet, and stores no email", async () => {
    mailbox = [...mails(2, "rita@test.invalid"), ...mails(2, "Omar Diaz <omar@acme-staffing.invalid>", 3, "o")];
    const result = await loadSuggestions("last:30");
    expect(result).toMatchObject({ ok: true, suggestions: [{ email: "omar@acme-staffing.invalid", name: "Omar Diaz", count: 2 }] });
    expect(db.activities).toEqual([]);
    expect(connection()).toMatchObject({ last_scanned_at: new Date(NOW).toISOString(), last_synced_at: null });
  });

  it("stores who was found and how, and why others were left out, but no text and no subject", async () => {
    const text = "MARKER-7781\nRegards,\nOmar Diaz\nTechnical Recruiter\nAcme Staffing\n555-010-7150";
    mailbox = [
      { id: "o1", from: "Omar Diaz <omar@acme-staffing.invalid>", to: ME, subject: "MARKER-7782 role", at: NOW - DAY, text },
      { id: "n1", from: "no-reply@board.invalid", to: ME, subject: "New role", at: NOW - DAY, text },
      { id: "p1", from: "Mum <mum@gmail.com>", to: ME, subject: "Dinner", at: NOW - DAY, text },
    ];
    db.gmail_suggestions = [{ user_id: "u1", email: "before@test.invalid", processed_at: daysAgo(3) }];
    const result = await loadSuggestions("last:30");
    expect(result).toMatchObject({ ok: true, suggestions: [{ name: "Omar Diaz", title: "Technical Recruiter", company: "Acme Staffing", phone: "(555) 010-7150", kind: "recruiter" }, { email: "mum@gmail.com", kind: "unknown" }] });
    expect(opened).toEqual(["o1"]);
    expect(JSON.stringify(result)).not.toContain("MARKER-7781");
    expect(JSON.stringify(db)).not.toContain("MARKER");
    expect(db.gmail_suggestions.map((r) => r.email).sort()).toEqual(["before@test.invalid", "mum@gmail.com", "no-reply@board.invalid", "omar@acme-staffing.invalid"]);
    expect(db.gmail_suggestions.find((r) => r.email === "no-reply@board.invalid")).toMatchObject({ kind: "automated", exclusion_reason: "address", full_name: null, processed_at: new Date(NOW).toISOString() });
    expect(db.gmail_suggestions.find((r) => r.email === "omar@acme-staffing.invalid")).toMatchObject({ sender_name: "Omar Diaz", title_source: "signature", company_source: "signature", exclusion_reason: null });
  });

  it("opens at most 60 emails, and the newest two of a person", async () => {
    mailbox = [...mails(50, "Omar <omar@acme.invalid>", 1, "o"), ...Array.from({ length: 80 }, (_, i) => mails(1, `Al B <al${i}@acme.invalid>`, 2, `a${i}-`)).flat()];
    expect((await loadSuggestions("last:30")).ok).toBe(true);
    expect(opened).toHaveLength(60);
    expect(new Set(opened).size).toBe(60);
    expect(opened.filter((id) => id.startsWith("o"))).toEqual(["o0"]);
  });

  it("hides nobody who writes about jobs only because their email was not opened, and keeps what is known about them", async () => {
    const text = "Regards,\nTechnical Recruiter\n555-010-7150";
    mailbox = Array.from({ length: 80 }, (_, i) => ({ id: `r${i}`, from: `R <r${i}@acme.invalid>`, to: ME, subject: "Java role", at: NOW - (i + 1) * 60_000, text, bulk: true }));
    db.gmail_suggestions = [{ user_id: "u1", email: "r79@acme.invalid", title: "Senior Recruiter", processed_at: daysAgo(3) }];
    const result = await loadSuggestions("last:30");
    expect(opened).toHaveLength(60);
    expect(db.gmail_suggestions).toHaveLength(80);
    expect(db.gmail_suggestions.filter((r) => r.exclusion_reason)).toEqual([]);
    expect(db.gmail_suggestions.find((r) => r.email === "r79@acme.invalid")).toMatchObject({ title: "Senior Recruiter" });
    expect(result.ok && result.suggestions.filter((s) => s.kind === "recruiter")).toHaveLength(60);
    expect(result.ok && result.suggestions.filter((s) => s.unread)).toHaveLength(20);
  });

  it("keeps the details of an earlier check when this one finds none, and shows them", async () => {
    db.gmail_suggestions = [{ user_id: "u1", email: "omar@acme.invalid", title: "Recruiter", phone: "(555) 010-7150", processed_at: daysAgo(3) }];
    mailbox = [{ id: "s1", from: ME, to: "omar@acme.invalid", subject: "Hello", at: NOW - DAY }];
    expect(await loadSuggestions("last:30")).toMatchObject({ ok: true, suggestions: [{ email: "omar@acme.invalid", title: "Recruiter", phone: "(555) 010-7150", count: 1 }] });
    expect(db.gmail_suggestions).toMatchObject([{ email: "omar@acme.invalid", title: "Recruiter", phone: "(555) 010-7150" }]);
  });

  it("adds a colleague's company to what an earlier check found, and forgets who no check saw for 90 days", async () => {
    const stored = { user_id: "u1", phone: null, company: null, company_source: null, exclusion_reason: null, processed_at: daysAgo(100) };
    db.gmail_suggestions = [{ ...stored, email: "omar@acme.invalid", title: "Recruiter" }, { ...stored, email: "gone@acme.invalid", title: "Recruiter" }];
    mailbox = [
      { id: "r1", from: "Rita Verma <rita.verma@acme.invalid>", to: ME, subject: "Java role", at: NOW - DAY, text: "Regards,\nRita Verma\nTechnical Recruiter\nAcme Staffing" },
      { id: "o1", from: "Omar <omar@acme.invalid>", to: ME, subject: "BI role", at: NOW - DAY, text: "Can we talk?" },
    ];
    expect((await loadSuggestions("last:30")).ok).toBe(true);
    expect(db.gmail_suggestions.map((r) => r.email).sort()).toEqual(["omar@acme.invalid", "rita.verma@acme.invalid"]);
    expect(db.gmail_suggestions.find((r) => r.email === "omar@acme.invalid")).toMatchObject({ title: "Recruiter", company: "Acme Staffing", company_source: "known_domain", processed_at: new Date(NOW).toISOString() });
  });

  it("shows again who was left out before and is now read and found to be a person", async () => {
    db.gmail_suggestions = [{ user_id: "u1", email: "omar@acme.invalid", exclusion_reason: "bulk", title: null, company: null, company_source: null, phone: null, processed_at: daysAgo(3) }];
    mailbox = [{ id: "o1", from: "Omar <omar@acme.invalid>", to: ME, subject: "BI role", at: NOW - DAY, text: "Can we talk?" }];
    expect(await loadSuggestions("last:30")).toMatchObject({ ok: true, suggestions: [{ email: "omar@acme.invalid" }] });
    expect(db.gmail_suggestions).toMatchObject([{ email: "omar@acme.invalid", exclusion_reason: null }]);
  });

  it("does not call a mailbox checked that is connected right after the result is stored", async () => {
    mailbox = mails(1, "Omar <omar@acme.invalid>");
    refuses = (call) => {
      if (call === "gmail_connections update") connection().google_email = "other@test.invalid";
      return false;
    };
    expect((await loadSuggestions("last:30")).ok).toBe(true);
    expect(connection().last_scanned_at).toBeUndefined();
  });

  it("stores nothing when another mailbox is connected during the check", async () => {
    mailbox = mails(1, "Omar <omar@acme.invalid>");
    gmailFails = (url) => {
      if (/messages\/./.test(url.pathname)) connection().google_email = "other@test.invalid";
      return null;
    };
    expect(await loadSuggestions("last:30")).toEqual({ ok: false, error: "Gmail was disconnected or changed meanwhile. Open this page again." });
    expect(db.gmail_suggestions).toEqual([]);
  });

  it("says so when the result cannot be saved", async () => {
    mailbox = mails(1, "Omar <omar@acme.invalid>");
    refuses = (call) => call === "gmail_suggestions upsert";
    expect(await loadSuggestions("last:30")).toMatchObject({ ok: false, error: "We couldn't save the result. Please try again. Reference: abcd1234" });
  });

  it("fills in the title from the sender's name, and the name of a company that is saved", async () => {
    db.companies = [{ id: "v9", name: "Acme Staffing, LLC", website: "https://acme-staffing.invalid" }];
    mailbox = mails(1, "Omar Recruiter <omar@acme-staffing.invalid>");
    expect(await loadSuggestions("last:30")).toMatchObject({ ok: true, suggestions: [{ name: "Omar", title: "Recruiter", company: "Acme Staffing, LLC" }] });
  });

  it("knows every contact when there are more than 1,000", async () => {
    db.contacts = Array.from({ length: 1500 }, (_, i) => contact(`c${i}`, `c${i}@test.invalid`));
    mailbox = mails(1, "c1400@test.invalid");
    expect(await loadSuggestions("last:30")).toEqual({ ok: true, suggestions: [], more: false });
  });

  describe("of a period", () => {
    const at = (id: string, from: string, time: string): Mail => ({ id, from, to: ME, at: Date.parse(time) });
    const emails = (r: Awaited<ReturnType<typeof loadSuggestions>>) => (r.ok ? r.suggestions.map((s) => s.email).sort() : r);

    it("begins and ends at the user's midnight, and asks Google only for that", async () => {
      // December in Chicago is 06:00 UTC on Dec 1 until 06:00 UTC on Jan 1.
      mailbox = [
        at("a", "early@acme.invalid", "2026-12-01T05:59:59.999Z"), at("b", "first@acme.invalid", "2026-12-01T06:00:00.000Z"),
        at("c", "nov@acme.invalid", "2026-11-01T05:00:00.000Z"), at("d", "oct@acme.invalid", "2026-11-01T04:59:59.000Z"),
      ];
      expect(emails(await loadSuggestions("month:2026-12-15"))).toEqual(["first@acme.invalid"]);
      expect(emails(await loadSuggestions("preset:last_month"))).toEqual(["early@acme.invalid", "nov@acme.invalid"]);
      expect(emails(await loadSuggestions("custom:2026-10-31:2026-10-31"))).toEqual(["oct@acme.invalid"]);
      expect(emails(await loadSuggestions("all"))).toHaveLength(4);
      expect(searches.slice(0, 3).every((q) => /^after:\d+ before:\d+ /.test(q))).toBe(true);
      expect(searches[3]).not.toMatch(/after|before|newer/);
      expect(read.filter((id) => id === "d")).toHaveLength(2); // its own day, and all time
    });

    it("is remembered, also when Gmail fails, and keeps what other periods found", async () => {
      mailbox = [at("a", "new@acme.invalid", "2026-12-20T12:00:00Z"), at("b", "old@acme.invalid", "2025-05-20T12:00:00Z")];
      await loadSuggestions("year:2025-01-01");
      await loadSuggestions("last:30");
      expect(db.gmail_suggestions.map((r) => r.email).sort()).toEqual(["new@acme.invalid", "old@acme.invalid"]);
      gmailFails = () => new Response("", { status: 503 });
      await loadSuggestions("day:2026-12-20");
      expect(db.page_filters).toMatchObject([{ page: "gmail_suggestions", period: "day:2026-12-20", date_field: "last_email" }]);
    });

    it("still works when it cannot be remembered", async () => {
      mailbox = [at("a", "new@acme.invalid", "2026-12-20T12:00:00Z")];
      refuses = (call) => call.startsWith("page_filters");
      expect(emails(await loadSuggestions("last:30"))).toEqual(["new@acme.invalid"]);
    });

    it("says when there are more emails than it checks", async () => {
      mailbox = mails(201, "omar@acme.invalid").map((m, i) => ({ ...m, at: NOW - i * 60_000 }));
      expect(await loadSuggestions("last:7")).toMatchObject({ ok: true, more: true, suggestions: [{ count: 200 }] });
      mailbox.pop();
      expect(await loadSuggestions("last:7")).toMatchObject({ ok: true, more: false });
    });

    it.each(["", "last:31", "day:2026-12-20 OR in:sent", null as never])("refuses %j without asking Google", async (value) => {
      expect(await loadSuggestions(value)).toEqual({ ok: false, error: "Choose a valid period." });
      expect(fetch).not.toHaveBeenCalled();
      expect(db.page_filters).toEqual([]);
    });
  });

  it("finds nobody in an empty mailbox", async () => {
    expect(await loadSuggestions("last:30")).toEqual({ ok: true, suggestions: [], more: false });
  });

  it("tells a missing connection, expired access and a silent Gmail apart", async () => {
    gmailFails = () => new Response("", { status: 503 });
    expect(await loadSuggestions("last:30")).toEqual({ ok: false, error: "Gmail didn't respond. Try again in a minute." });
    connection().refresh_token_enc = "damaged";
    expect(await loadSuggestions("last:30")).toEqual({ ok: false, error: "Google access expired. Disconnect and connect Gmail again." });
    db.gmail_connections = [];
    expect(await loadSuggestions("last:30")).toMatchObject({ ok: false, notConnected: true });
  });
});
