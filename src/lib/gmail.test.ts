import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { GmailAuthError, decryptToken, encryptToken, getAccessToken, listMessageIds, revokeToken } = await import("./gmail");

describe("token encryption", () => {
  const key = randomBytes(32);
  it("round-trips and uses a fresh IV each time", () => {
    const a = encryptToken("1//refresh-token", key);
    const b = encryptToken("1//refresh-token", key);
    expect(a).not.toBe(b);
    expect(a).not.toContain("refresh-token");
    expect(decryptToken(a, key)).toBe("1//refresh-token");
  });
  it("rejects a tampered token or the wrong key", () => {
    const sealed = encryptToken("secret", key);
    const parts = sealed.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptToken(parts.join("."), key)).toThrow(GmailAuthError);
    expect(() => decryptToken(sealed, randomBytes(32))).toThrow(GmailAuthError);
  });
  it("does not ask for a new connection when the key itself is missing", () => {
    vi.stubEnv("GMAIL_TOKEN_KEY", "");
    expect(() => decryptToken(encryptToken("secret", key))).toThrow("GMAIL_TOKEN_KEY must be 32 bytes");
    vi.unstubAllEnvs();
  });
});

describe("revokeToken", () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each([
    [new Response("{}"), true],
    [Response.json({ error: "invalid_token" }, { status: 400 }), true], // gone already
    [Response.json({ error: "server_error" }, { status: 500 }), false],
    [new Response("<html>", { status: 502 }), false],
  ])("says whether Google confirmed (%#)", async (answer, confirmed) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(answer));
    expect(await revokeToken("t")).toBe(confirmed);
  });
  it("is not confirmed without a connection", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    expect(await revokeToken("t")).toBe(false);
  });
});

describe("when Google does not answer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("gives up after 10 seconds on every call", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
    const real = AbortSignal.timeout.bind(AbortSignal);
    const limit = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real(5));
    // Like a server that never answers: ends only when the caller stops waiting.
    vi.stubGlobal("fetch", (_: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))));
    await expect(getAccessToken("t")).rejects.toMatchObject({ name: "TimeoutError" });
    await expect(listMessageIds("t", "q", 1)).rejects.toMatchObject({ name: "TimeoutError" });
    await revokeToken("t"); // best effort, but it must end
    expect(limit.mock.calls).toEqual([[10_000], [10_000], [10_000]]);
  });
});
