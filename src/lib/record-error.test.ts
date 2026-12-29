import { globSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/health/route";
import { onRequestError } from "@/instrumentation";
import { PLACES, recordError } from "./record-error";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The newest migration that defines the function counts.
const sql = globSync("supabase/migrations/*.sql").toSorted().map((f) => readFileSync(f, "utf8")).findLast((text) => /function public\.record_error\(/.test(text))!;
const listed = (name: string) => [...sql.match(new RegExp(`${name} constant text\\[\\] := array\\[([\\s\\S]+?)\\];`))![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

it("the database knows the same places as the code", () => {
  expect(listed("places")).toEqual([...PLACES]);
});

// A new page needs a migration that replaces record_error() with a longer list. Until then its errors are stored as "other".
it("the database knows every page and address", () => {
  const pages = globSync("src/app/**/{page.tsx,route.ts}").map((f) => f.replace(/^src\/app|\/(page\.tsx|route\.ts)$/g, "").replace(/\/\([^/]+\)/g, "") || "/");
  expect(pages.length).toBeGreaterThan(30);
  expect(listed("routes").toSorted()).toEqual([...pages, "/_not-found", "/proxy"].toSorted());
});

describe("onRequestError", () => {
  const report = (error: unknown, routePath: string) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    return onRequestError(error, { path: "/app/contacts/123?q=ann", method: "GET", headers: {} }, { routerKind: "App Router", routePath, routeType: "render", renderSource: "react-server-components", revalidateReason: undefined });
  };
  it("sends the pattern and the number, and tells the host to wait instead of the person", async () => {
    let answer: (response: Response) => void = () => {};
    const fetch = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));
    const waitUntil = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal(Symbol.for("@next/request-context") as unknown as string, { get: () => ({ waitUntil }) });
    // Returns although the database has not answered.
    expect(report(Object.assign(new TypeError("Ann Smith"), { digest: "1234567890" }), "/(auth)/login/page")).toBeUndefined();
    expect(JSON.parse((fetch.mock.calls as unknown as [string, RequestInit][])[0][1].body as string)).toEqual({ p_place: "render /login", p_code: "TypeError", p_reference: "1234567890" });
    expect(waitUntil).toHaveBeenCalledOnce();
    answer(new Response());
    await waitUntil.mock.calls[0][0];
  });
  it("leaves out a number it does not know", () => {
    const fetch = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal("fetch", fetch);
    report(Object.assign(new Error("x"), { digest: "Ann Smith" }), "/page");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ p_place: "render /", p_code: "Error", p_reference: "" });
    expect(String(vi.mocked(console.error).mock.calls)).not.toMatch(/Ann/);
  });
});

it("the health check gives up after 5 seconds without an answer", async () => {
  const real = AbortSignal.timeout.bind(AbortSignal);
  const limit = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real(5));
  vi.stubGlobal("fetch", (_: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))));
  expect((await GET()).status).toBe(503);
  expect(limit).toHaveBeenCalledWith(5000);
});

it("the health check asks the database and the sign-in service", async () => {
  const check = async (database: () => Response, signIn: () => Response) => {
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      expect(init.headers).toMatchObject({ apikey: "public" });
      return url === "https://db.test/auth/v1/health" ? signIn() : database();
    });
    vi.stubGlobal("fetch", fetch);
    const answer = await GET();
    expect(fetch).toHaveBeenCalledTimes(2);
    return [answer.status, await answer.json()];
  };
  const yes = () => Response.json(true);
  const down = () => new Response("{}", { status: 503 });
  expect(await check(yes, yes)).toEqual([200, { ok: true }]);
  expect(await check(yes, down)).toEqual([503, { ok: false }]);
  expect(await check(yes, () => { throw new TypeError("fetch failed"); })).toEqual([503, { ok: false }]);
  expect(await check(down, yes)).toEqual([503, { ok: false }]);
  expect(await check(() => Response.json(false), yes)).toEqual([503, { ok: false }]);
});

it("sends the public key and no session", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", fetch);
  await recordError("sign up", "23505", "0a1b2c3d");
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe("https://db.test/rest/v1/rpc/record_error");
  expect(init.headers).toEqual({ apikey: "public", "content-type": "application/json" });
  expect(JSON.parse(init.body)).toEqual({ p_place: "sign up", p_code: "23505", p_reference: "0a1b2c3d" });
});

it("never throws", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("no connection")));
  await recordError("sign up", "23505", "0a1b2c3d");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  await recordError("sign up", "23505", "0a1b2c3d");
});
