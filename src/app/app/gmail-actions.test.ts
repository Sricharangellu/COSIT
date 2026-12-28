import { beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/gmail", async (original) => ({
  ...(await original<typeof import("@/lib/gmail")>()),
  decryptToken: () => "token",
  getAccessToken: async () => "access",
  listMessageIds: vi.fn(),
  getMessageMeta: async () => ({
    id: "m1",
    threadId: "t1",
    internalDate: "1767348000000",
    payload: { headers: [{ name: "From", value: "rita@test.invalid" }, { name: "To", value: "ann@test.invalid" }, { name: "Subject", value: "Hello" }] },
  }),
}));
const { requireUser } = await import("@/lib/auth");
const { GmailAuthError, listMessageIds } = await import("@/lib/gmail");
const { syncGmail } = await import("./gmail-actions");

const refused = { data: null, error: { code: "57014", message: "refused by the test" } };
const contacts = { data: [{ id: "c1", email: "rita@test.invalid", company_id: null, full_name: "Rita" }], error: null };
const connection = { data: { google_email: "ann@test.invalid", refresh_token_enc: "x", last_synced_at: null }, error: null };

/** A database client whose calls all answer with the result given for their table. */
function database(results: Record<string, unknown>) {
  const from = (table: string) => {
    const query: unknown = new Proxy({}, { get: (_, key) => (key === "then" ? (done: (r: unknown) => void) => done(results[table]) : () => query) });
    return query;
  };
  vi.mocked(requireUser).mockResolvedValue({ supabase: { from }, user: { id: "u1" } } as never);
}

beforeEach(() => {
  vi.mocked(listMessageIds).mockReset().mockResolvedValue(["m1"]);
});

it("does not blame Gmail when COSIT cannot save the emails", async () => {
  database({ gmail_connections: connection, contacts, activities: refused });
  expect(await syncGmail()).toEqual({ error: "We couldn't save your emails. Please try again. Reference: abcd1234" });
});

it("does not blame Gmail when COSIT cannot read the contacts", async () => {
  database({ gmail_connections: connection, contacts: refused });
  expect(await syncGmail()).toEqual({ error: "We couldn't read your data. Please try again. Reference: abcd1234" });
});

it("still names Google when Google is the cause", async () => {
  database({ gmail_connections: connection, contacts, activities: { data: [{ id: "a1" }], error: null } });
  expect(await syncGmail()).toEqual({ ok: true, message: "1 new email logged." });
  vi.mocked(listMessageIds).mockRejectedValueOnce(new Error("Gmail API error (500)"));
  expect((await syncGmail()).error).toMatch(/^Gmail didn't respond/);
  vi.mocked(listMessageIds).mockRejectedValueOnce(new GmailAuthError("expired"));
  expect((await syncGmail()).error).toMatch(/^Google access expired/);
});
