// requireUser(), the proxy and signing out with the real Supabase library, and answers of the sign-in service made up here.
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as signOut } from "@/app/auth/signout/route";
import { proxy } from "@/proxy";
import { requireUser } from "./auth";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
const jar = vi.hoisted(() => new Map<string, string>());
const locked = vi.hoisted(() => ({ on: false })); // cookies that cannot be changed
vi.mock("./record-error", () => ({ recordError: vi.fn(), finishLater: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options?: { maxAge?: number }) => {
      if (locked.on) throw new Error("read only");
      return options?.maxAge === 0 ? jar.delete(name) : jar.set(name, value);
    },
  }),
}));

const NAME = "sb-db-auth-token";
/** The cookie of someone who is signed in. `expired`: the library must ask for a new session first. */
const cookie = (expired = false) => {
  const expires_at = Math.floor(Date.now() / 1000) + (expired ? -60 : 3600);
  return `base64-${Buffer.from(JSON.stringify({ access_token: "a.b.c", refresh_token: "r1", expires_at, expires_in: 3600, token_type: "bearer", user: { id: "u1" } })).toString("base64url")}`;
};
const answer = (status: number, body: object) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" } })));
const limited = () => answer(429, { code: "over_request_rate_limit", message: "slow down" });
/** Renewing works, and then the service has a problem. */
const renewedThen = (status: number) =>
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
    String(input).includes("/token")
      ? Response.json({ access_token: "d.e.f", refresh_token: "r2", expires_in: 3600, token_type: "bearer", user: { id: "u1" } })
      : new Response("{}", { status })));
const refreshToken = (value = "") => JSON.parse(Buffer.from(value.replace("base64-", ""), "base64url").toString()).refresh_token;
const outages: [string, () => void][] = [
  ["no connection", () => vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")))],
  ["503", () => answer(503, { message: "down" })],
  ["429", limited],
  ["429 as a web page", () => vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 429 })))],
];

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public");
  vi.stubEnv("COSIT_COMPANIES", "on");
  locked.on = false;
  jar.clear();
  jar.set(NAME, cookie());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("requireUser", () => {
  it("returns the user the service confirmed", async () => {
    answer(200, { id: "u1", email: "ann@x.test" });
    expect((await requireUser()).user.id).toBe("u1");
  });
  it("sends people without a valid session to the login page", async () => {
    answer(403, { code: "session_not_found", message: "gone" });
    await expect(requireUser()).rejects.toThrow("redirect /login");
    jar.clear();
    await expect(requireUser()).rejects.toThrow("redirect /login");
  });
  it.each(outages)("fails, and does not send them to the login page: %s", async (_, start) => {
    start();
    const failure = await requireUser().catch((e: Error) => e);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).not.toMatch(/redirect/);
  });
  it("keeps the session when renewing it was one request too many", async () => {
    const before = cookie(true);
    jar.set(NAME, before);
    limited();
    await expect(requireUser()).rejects.toThrow("slow down");
    expect(jar.get(NAME)).toBe(before);
  });
  it.each([429, 503])("keeps a session that was just renewed: then %s", async (status) => {
    jar.set(NAME, cookie(true));
    renewedThen(status);
    await expect(requireUser()).rejects.not.toThrow("redirect");
    expect(refreshToken(jar.get(NAME))).toBe("r2");
  });
});

describe("proxy", () => {
  const visit = (path: string, value: string | null = cookie()) => proxy(new NextRequest(`https://app.test${path}`, { headers: value ? { cookie: `${NAME}=${value}` } : {} }));
  it("sends people without a valid session to the login page", async () => {
    answer(403, { code: "session_not_found", message: "gone" });
    for (const value of [cookie(), null]) expect((await visit("/app", value)).headers.get("location")).toBe("https://app.test/login");
  });
  it.each(outages)("leaves the answer to the page, which asks again: %s", async (_, start) => {
    start();
    const passed = await visit("/app/contacts");
    expect(passed.headers.get("location")).toBeNull();
    expect(passed.headers.get("x-middleware-next")).toBe("1");
    // Not signed in as far as anyone knows, so the login page stays the login page.
    expect((await visit("/login")).headers.get("location")).toBeNull();
  });
  it("still sends visitors without a session to the login page during an outage", async () => {
    outages[0][1]();
    expect((await visit("/app", null)).headers.get("location")).toBe("https://app.test/login");
  });
  it("keeps the session when renewing it was one request too many", async () => {
    limited();
    const value = cookie(true);
    const passed = await visit("/app", value);
    expect(passed.headers.get("location")).toBeNull();
    expect(passed.headers.get("set-cookie")).toBeNull();
    expect(passed.headers.get("x-middleware-request-cookie")).toBe(`${NAME}=${value}`);
  });
  it.each([429, 503])("keeps a session that was just renewed: then %s", async (status) => {
    renewedThen(status);
    const passed = await visit("/app", cookie(true));
    expect(passed.headers.get("location")).toBeNull();
    expect(refreshToken(passed.cookies.get(NAME)?.value)).toBe("r2");
    expect(refreshToken(passed.headers.get("x-middleware-request-cookie")?.split("=")[1])).toBe("r2");
  });
});

describe("signing out", () => {
  const leave = () => signOut(new NextRequest("https://app.test/auth/signout", { method: "POST", body: new FormData() }));
  it.each(outages)("ends the session on this computer although the service has a problem: %s", async (_, start) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    start();
    expect((await leave()).headers.get("location")).toBe("https://app.test/login");
    expect(jar.has(NAME)).toBe(false);
    expect(String(log.mock.calls)).toContain("sign out other sessions");
    log.mockRestore();
  });
  it("does not pretend when the session is still here", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    limited();
    locked.on = true;
    const answer = await leave();
    expect([answer.status, answer.headers.get("location")]).toEqual([503, null]);
    expect(await answer.text()).toMatch(/still logged in/);
    log.mockRestore();
  });
});
