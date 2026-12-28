import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PLACES, recordError } from "./record-error";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("the database knows the same places as the code", () => {
  const sql = readFileSync("supabase/migrations/20261226100000_monitoring.sql", "utf8");
  const list = sql.match(/places constant text\[\] := array\[([^\]]+)\]/)![1];
  expect([...list.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([...PLACES]);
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
