// The whole reset flow against a small imitation of Supabase Auth: request, open the link, set the password.
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ origin: "https://app.test" }), cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { requestPasswordReset, updatePassword } from "@/app/(auth)/actions";
import { readRecoveryLink } from "./recovery-link";

const user = { id: randomUUID(), email: "ann@x.test", aud: "authenticated", role: "authenticated" };
let password: string;
let links: Map<string, { redirectTo: string; pkce: boolean; expired: boolean }>;
let sessions: Set<string>;
let recoverStatus: number;
let outage: number | null;
let server: Server;

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "", "http://auth");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const reply = (status: number, data?: object) =>
      res
        .writeHead(status, { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" })
        .end(data && JSON.stringify(data));
    if (outage) return reply(outage, { code: outage === 429 ? "over_request_rate_limit" : "unexpected_failure", msg: "down" });
    const token = (req.headers.authorization ?? "").replace("Bearer ", "");
    switch (`${req.method} ${url.pathname.replace("/auth/v1", "")}`) {
      case "POST /recover":
        if (recoverStatus !== 200) return reply(recoverStatus, { code: "over_email_send_rate_limit", msg: "too soon" });
        if (body.email === user.email)
          links.set(randomUUID(), {
            redirectTo: url.searchParams.get("redirect_to") ?? "",
            pkce: Boolean(body.code_challenge),
            expired: false,
          });
        return reply(200, {});
      case "GET /user":
        return sessions.has(token) ? reply(200, user) : reply(403, { code: "session_not_found", msg: "gone" });
      case "PUT /user":
        if (!sessions.has(token)) return reply(403, { code: "session_not_found", msg: "gone" });
        if (body.password === password) return reply(422, { code: "same_password", msg: "same" });
        password = body.password;
        return reply(200, user);
      case "POST /logout":
        if (url.searchParams.get("scope") === "global") sessions.clear();
        return reply(204);
      default:
        return reply(400, { code: "refresh_token_not_found", msg: "gone" });
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test");
});
afterAll(() => {
  vi.unstubAllEnvs();
  server.close();
});
beforeEach(() => {
  password = "old password";
  links = new Map();
  sessions = new Set();
  recoverStatus = 200;
  outage = null;
  vi.restoreAllMocks();
});

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const request = (email = user.email) => requestPasswordReset({}, form({ email }));

/** What Supabase does when a link is clicked: use it up and redirect. Returns the address the browser lands on. */
function open(id: string) {
  const link = links.get(id);
  links.delete(id);
  if (!link || link.expired) return new URL("https://app.test/reset-password#error=access_denied&error_code=otp_expired");
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: user.id, exp })}.${randomUUID().replaceAll("-", "")}`;
  sessions.add(token);
  return new URL(`${link.redirectTo}#access_token=${token}&refresh_token=r1&expires_in=3600&token_type=bearer&type=recovery`);
}
const newestLink = () => [...links.keys()].at(-1) ?? "";
const save = (tokens: { access_token: string; refresh_token: string }, next = "new password", confirm = next) =>
  updatePassword({}, form({ ...tokens, password: next, confirm_password: confirm }));

async function openedLink() {
  await request();
  const tokens = readRecoveryLink(open(newestLink()).hash);
  if (!tokens) throw new Error("the link was refused");
  return tokens;
}

describe("asking for a link", () => {
  it("sends one that leads to the reset page in any browser, and leaves the password alone", async () => {
    expect((await request()).ok).toBe(true);
    // A PKCE link would only work in the browser that asked for it.
    expect([...links.values()]).toEqual([{ redirectTo: "https://app.test/reset-password", pkce: false, expired: false }]);
    expect(password).toBe("old password");
  });
  it("answers the same for unknown emails and when Supabase says it is too soon", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const known = await request();
    expect(await request("nobody@x.test")).toEqual(known);
    recoverStatus = 429;
    expect(await request()).toEqual(known);
    expect(JSON.parse(String(log.mock.calls[0]))).toMatchObject({ place: "password reset request", code: "over_email_send_rate_limit" });
  });
});

describe("setting the password", () => {
  it("changes it and ends every session", async () => {
    const tokens = await openedLink();
    sessions.add("another device");
    expect(await save(tokens)).toEqual({ ok: true });
    expect(password).toBe("new password");
    expect(sessions.size).toBe(0);
  });
  it("refuses expired, reused and invented links", async () => {
    await request();
    const id = newestLink();
    links.get(id)!.expired = true;
    expect(readRecoveryLink(open(id).hash)).toBeNull();
    await request();
    const used = newestLink();
    expect(readRecoveryLink(open(used).hash)).not.toBeNull();
    expect(readRecoveryLink(open(used).hash)).toBeNull();
    expect(readRecoveryLink("")).toBeNull();
    expect(readRecoveryLink("#access_token=a&refresh_token=b&type=signup")).toBeNull();
    expect(await save({ access_token: "made.up.token", refresh_token: "r" })).toMatchObject({ linkExpired: true });
    expect(password).toBe("old password");
  });
  it("does not call the link expired when the sign-in service has a problem", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const tokens = await openedLink();
    for (outage of [503, 429]) {
      const result = await save(tokens);
      expect(result.linkExpired).toBeUndefined();
      expect(result.error).toBe("We couldn't change your password. Please try again.");
    }
    expect(log.mock.calls.map((c) => JSON.parse(String(c)).code)).toEqual(["AuthRetryableFetchError", "over_request_rate_limit"]);
    outage = null;
    expect(await save(tokens)).toEqual({ ok: true });
  });
  it("cannot be sent twice", async () => {
    const tokens = await openedLink();
    await save(tokens);
    expect(await save(tokens, "attacker password")).toMatchObject({ linkExpired: true });
    expect(password).toBe("new password");
  });
  it("lets people correct mistakes without a new link", async () => {
    const tokens = await openedLink();
    expect((await save(tokens, "new password", "different")).fieldErrors).toHaveProperty("confirm_password");
    expect((await save(tokens, "short")).error).toBe("Use at least 8 characters");
    expect((await save(tokens, "old password")).error).toMatch(/haven't used/);
    expect(password).toBe("old password");
    expect(await save(tokens)).toEqual({ ok: true });
  });
  it("needs a session from a link", async () => {
    expect((await save({ access_token: "", refresh_token: "" })).error).toBeDefined();
    expect(password).toBe("old password");
  });
  it("keeps tokens and passwords out of the logs", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const tokens = await openedLink();
    await save(tokens);
    await save(tokens, "attacker password");
    const logged = JSON.stringify(spies.map((s) => s.mock.calls));
    for (const secret of [tokens.access_token, "new password", "attacker password"]) expect(logged).not.toContain(secret);
  });
});
