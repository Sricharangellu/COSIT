import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/auth";
import { form, ID, type Row } from "./_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "UTC" }));
const { deleteView, renameView, replaceView, saveView, setDefaultView } = await import("./view-actions");

/** What reached the database, and what it answers. */
let sent: [string, unknown][] = [];
let answers: Record<string, { data?: unknown; count?: number; error?: { code: string; message: string } }> = {};
beforeEach(() => {
  sent = [];
  answers = {};
  const reply = (key: string, usual: object) => ({ data: null, count: null, error: null, ...usual, ...answers[key] });
  const from = (table: string) => {
    let kind = "count";
    const query = {
      select: () => query,
      eq: (k: string, v: unknown) => (sent.push([`${kind} where ${k}`, v]), query),
      insert: (v: Row) => ((kind = "insert"), sent.push([`insert ${table}`, v]), query),
      update: (v: Row) => ((kind = "update"), sent.push([`update ${table}`, v]), query),
      delete: () => ((kind = "delete"), query),
      single: () => query,
      then: (done: (a: unknown) => void) => done(reply(kind, kind === "insert" ? { data: { id: ID } } : { data: [{ id: ID }], count: 3 })),
    };
    return query;
  };
  const rpc = async (name: string, values: Row) => (sent.push([name, values]), reply("rpc", { data: true }));
  vi.mocked(requireUser).mockResolvedValue({ supabase: { from, rpc }, user: { id: "u1" } } as never);
});
const VIEW = { page: "submissions", name: " Good rates ", query: "sort=title&stage=in:offer" };
const TAKEN = "You already have a view with this name. Choose another name, or update that view.";

describe("saving a view", () => {
  it("stores the page, the name and the conditions in one order, and nothing else", async () => {
    expect(await saveView({}, form({ ...VIEW, user_id: "someone", is_default: "true", view: "x" }))).toEqual({ ok: true, view: ID, message: "View saved." });
    expect(sent.find(([k]) => k.startsWith("insert"))![1]).toEqual({ page: "submissions", name: "Good rates", query: "stage=in:offer&sort=title" });
    expect(sent.map(([k]) => k)).not.toContain("set_default_view");
  });
  it("opens it first when asked, through the function of the database", async () => {
    await saveView({}, form({ ...VIEW, first: "on" }));
    expect(sent.at(-1)).toEqual(["set_default_view", { p_page: "submissions", p_view: ID }]);
  });
  it("says so when only that failed", async () => {
    answers.rpc = { error: { code: "57014", message: "x" } };
    expect(await saveView({}, form({ ...VIEW, first: "on" }))).toMatchObject({ ok: true, message: expect.stringMatching(/does not open first yet.*abcd1234/) });
  });
  it("refuses conditions it cannot keep", async () => {
    for (const [query, name] of [["stage=in:nonsense", "Status"], ["workspace_id=is:1", "workspace_id"], ["sort=notes", "Sorting"], ["stage=in:offer,nonsense", "Status"]]) {
      expect((await saveView({}, form({ ...VIEW, query: query! }))).error).toBe(`Nothing was saved. These filters cannot be saved: ${name}. Remove them first.`);
      expect((await replaceView({}, form({ id: ID, page: "submissions", query: query! }))).error).toMatch(/^Nothing was saved/);
    }
    expect((await saveView({}, form({ page: "submissions", name: "x" }))).error).toMatch(/^Nothing was saved/);
    expect(sent.filter(([k]) => /^(insert|update) saved/.test(k))).toEqual([]);
  });
  it("asks for a name of at most 60 characters that is not taken", async () => {
    expect(await saveView({}, form({ ...VIEW, name: "  " }))).toMatchObject({ fieldErrors: { name: "Name is required" } });
    expect(await saveView({}, form({ ...VIEW, name: "x".repeat(61) }))).toMatchObject({ fieldErrors: { name: "Must be 60 characters or fewer" } });
    answers.insert = answers.update = { error: { code: "23505", message: "x" } };
    expect(await saveView({}, form(VIEW))).toMatchObject({ fieldErrors: { name: TAKEN } });
    expect(await renameView({}, form({ id: ID, name: "Other" }))).toMatchObject({ fieldErrors: { name: TAKEN } });
  });
  it("stops at 50, and when it cannot count them", async () => {
    answers.count = { count: 50 };
    expect((await saveView({}, form(VIEW))).error).toMatch(/50 views/);
    answers.count = { error: { code: "57014", message: "x" } };
    expect((await saveView({}, form(VIEW))).error).toMatch(/abcd1234/);
    expect(sent.some(([k]) => k.startsWith("insert"))).toBe(false);
  });
  it("only for a page that has lists", async () => expect((await saveView({}, form({ ...VIEW, page: "profiles" }))).error).toBeTruthy());
});

describe("changing a view", () => {
  it("updates only the conditions of the one asked for", async () => {
    expect(await replaceView({}, form({ id: ID, page: "submissions", query: "stage=in:offer", is_default: "true" }))).toEqual({ ok: true });
    expect(sent).toEqual([["update saved_views", { query: "stage=in:offer" }], ["update where id", ID], ["update where page", "submissions"]]);
  });
  it("says so when it is gone, or someone else's", async () => {
    answers.update = answers.delete = { data: [] };
    const gone = { error: "That no longer exists. Refresh the page." };
    expect(await renameView({}, form({ id: ID, name: "x" }))).toEqual(gone);
    expect(await replaceView({}, form({ id: ID, page: "submissions", query: "" }))).toEqual(gone);
    expect(await deleteView({}, form({ id: ID }))).toEqual(gone);
    answers.rpc = { error: { code: "P0001", message: "This view no longer exists." } };
    expect(await setDefaultView({}, form({ page: "submissions", id: ID }))).toEqual({ error: "This view no longer exists." });
  });
  it("can open the page with everything again", async () => {
    expect(await setDefaultView({}, form({ page: "submissions" }))).toEqual({ ok: true });
    expect(sent).toEqual([["set_default_view", { p_page: "submissions", p_view: null }]]);
  });
});
