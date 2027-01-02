// Changing the password and signing out other devices, against a small imitation of Supabase Auth.
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const signedIn = vi.hoisted(() => ({ requireUser: vi.fn() }));
const tooManyTries = vi.hoisted(() => vi.fn(async (): Promise<object | null> => null));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => signedIn);
vi.mock("@/lib/auth-limit", () => ({ tooManyTries }));

import { cookielessClient } from "@/lib/password-reset";
import { changePassword, signOutOtherDevices } from "./account-actions";

const user = { id: randomUUID(), email: "ann@x.test", aud: "authenticated", role: "authenticated" };
let password: string;
let sessions: Map<string, string>; // access token -> refresh token
let fail: Record<string, { status: number; code: string }>; // answers to give instead, by "METHOD /path"
let server: Server;
let device: SupabaseClient;
let here: string;

function newSession() {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: user.id, exp })}.${randomUUID().replaceAll("-", "")}`;
  const refresh_token = randomUUID();
  sessions.set(access_token, refresh_token);
  return { access_token, refresh_token, token_type: "bearer", expires_in: 3600, expires_at: exp, user };
}

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "", "http://auth");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const reply = (status: number, data?: object) =>
      res.writeHead(status, { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" }).end(data && JSON.stringify(data));
    const call = `${req.method} ${url.pathname.replace("/auth/v1", "")}`;
    if (fail[call]) return reply(fail[call].status, { code: fail[call].code, msg: "refused by the test" });
    const token = (req.headers.authorization ?? "").replace("Bearer ", "");
    if (call === "POST /token" && url.searchParams.get("grant_type") === "refresh_token")
      return [...sessions.values()].includes(body.refresh_token) ? reply(200, newSession()) : reply(400, { code: "refresh_token_not_found", msg: "gone" });
    if (call === "POST /token")
      return body.email === user.email && body.password === password ? reply(200, newSession()) : reply(400, { code: "invalid_credentials", msg: "wrong" });
    if (!sessions.has(token)) return reply(403, { code: "session_not_found", msg: "gone" });
    if (call === "GET /user") return reply(200, user);
    if (call === "PUT /user") {
      if (body.password === password) return reply(422, { code: "same_password", msg: "same" });
      password = body.password; // leaves other sessions alone, and does not ask for the current password: the weakest settings
      return reply(200, user);
    }
    if (call === "POST /logout") {
      const scope = url.searchParams.get("scope");
      for (const other of [...sessions.keys()]) if (scope === "global" || (scope === "others") !== (other === token)) sessions.delete(other);
      return reply(204);
    }
    return reply(404, {});
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test");
});
afterAll(() => {
  vi.unstubAllEnvs();
  server.close();
});
beforeEach(async () => {
  vi.restoreAllMocks();
  password = "old password";
  sessions = new Map();
  fail = {};
  device = cookielessClient();
  const mine = newSession();
  here = mine.access_token;
  await device.auth.setSession(mine);
  signedIn.requireUser.mockResolvedValue({ supabase: device, user });
});

const change = (current = "old password", next = "new password", confirm = next) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ current_password: current, password: next, confirm_password: confirm })) data.set(key, value);
  return changePassword({}, data);
};

describe("changing the password", () => {
  it("changes it, keeps this device and ends every other session with its refresh token", async () => {
    const other = newSession();
    expect(await change()).toEqual({ ok: true, message: "Password changed. Your other devices are signed out. In rare cases, access can last up to an hour." });
    expect(password).toBe("new password");
    expect([...sessions.keys()]).toEqual([here]); // the session that checked the password is gone too
    expect((await cookielessClient().auth.refreshSession(other)).error?.code).toBe("refresh_token_not_found");
  });
  it("refuses a wrong current password, even if Supabase would not ask for it", async () => {
    const other = newSession();
    expect((await change("a guess")).fieldErrors).toHaveProperty("current_password");
    expect(password).toBe("old password");
    expect([...sessions.keys()]).toEqual([here, other.access_token]);
  });
  it("needs someone signed in, before anything else", async () => {
    signedIn.requireUser.mockRejectedValue(new Error("to the login page"));
    await expect(change()).rejects.toThrow("to the login page");
    await expect(signOutOtherDevices()).rejects.toThrow("to the login page");
    expect(password).toBe("old password");
  });
  it("explains mistakes and leaves no session behind", async () => {
    expect((await change("old password", "new password", "different")).fieldErrors).toHaveProperty("confirm_password");
    expect((await change("old password", "short")).fieldErrors).toHaveProperty("password");
    expect((await change("")).fieldErrors).toHaveProperty("current_password");
    expect((await change("old password", "old password")).error).toMatch(/different from the current one/);
    fail = { "PUT /user": { status: 422, code: "weak_password" } };
    expect((await change()).error).toBe("Choose a stronger password.");
    expect([...sessions.keys()]).toEqual([here]);
  });
  it("logs it when the check's own session could not be ended", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fail = { "PUT /user": { status: 422, code: "same_password" }, "POST /logout": { status: 500, code: "unexpected_failure" } };
    expect((await change()).error).toMatch(/different from the current one/);
    expect(JSON.parse(String(log.mock.calls[0]))).toMatchObject({ level: "error", place: "sign out other sessions" });
  });
  it("says when there were too many tries", async () => {
    fail = { "POST /token": { status: 429, code: "over_request_rate_limit" } };
    expect((await change()).error).toMatch(/Too many tries/);
    expect(password).toBe("old password");
  });
  it("does not claim that other devices are signed out when that failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fail = { "POST /logout": { status: 500, code: "unexpected_failure" } };
    const result = await change();
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/couldn't confirm/);
  });
  it("keeps passwords out of the logs", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    fail = { "PUT /user": { status: 500, code: "unexpected_failure" } };
    expect((await change()).error).toMatch(/couldn't change/);
    const logged = JSON.stringify(spies.map((s) => s.mock.calls));
    expect(logged).toContain("password update");
    for (const secret of ["old password", "new password", here]) expect(logged).not.toContain(secret);
  });
});

describe("signing out other devices", () => {
  it("ends all sessions but this one, and leaves the password alone", async () => {
    const other = newSession();
    expect((await signOutOtherDevices()).ok).toBe(true);
    expect([...sessions.keys()]).toEqual([here]);
    expect((await cookielessClient().auth.refreshSession(other)).error?.code).toBe("refresh_token_not_found");
    expect(password).toBe("old password");
  });
  it("says so when it failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fail = { "POST /logout": { status: 500, code: "unexpected_failure" } };
    expect(await signOutOtherDevices()).toEqual({ error: "We couldn't sign out your other devices. Please try again." });
  });
});
