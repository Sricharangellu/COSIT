import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { decryptToken, encryptToken, getAccessToken, listMessageIds, revokeToken } = await import("./gmail");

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
    expect(() => decryptToken(parts.join("."), key)).toThrow();
    expect(() => decryptToken(sealed, randomBytes(32))).toThrow();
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
