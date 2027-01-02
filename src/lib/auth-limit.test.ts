import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logError } from "@/lib/log";
import { callAsVisitor } from "@/lib/record-error";

vi.mock("server-only", () => ({}));
let given = new Headers();
vi.mock("next/headers", () => ({ headers: async () => given }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/record-error", () => ({ callAsVisitor: vi.fn() }));
const { networkOf, tooManyTries } = await import("./auth-limit");

const KEY = Buffer.alloc(32, 7).toString("base64");
const answer = (body: unknown, status = 200) => vi.mocked(callAsVisitor).mockResolvedValue(Response.json(body, { status }));
const sent = (call = 0) => vi.mocked(callAsVisitor).mock.calls[call]![1];

beforeEach(() => {
  vi.stubEnv("AUTH_LIMIT_KEY", KEY);
  vi.stubEnv("VERCEL", "1");
  vi.clearAllMocks();
  given = new Headers({ "x-real-ip": "203.0.113.7" });
  answer(0);
});
afterEach(() => vi.unstubAllEnvs());

describe("the network of a visitor", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2"],
    ["2001:DB8:1:2::6", "2001:db8:1:2"],
    ["2001:db8::6", "2001:db8:0:0"],
    ["2001:0db8:0001:0002:ffff::", "2001:db8:1:2"],
    ["::1", "0:0:0:0"],
    ["fe80::1%eth0", "fe80:0:0:0"],
    ["64:ff9b::192.0.2.1", "64:ff9b:0:0"],
    ["", null],
    ["unknown", null],
    ["203.0.113.7, 198.51.100.1", null],
  ])("of %s is %s", (address, network) => expect(networkOf(address)).toBe(network));
});

describe("counting tries", () => {
  it("does nothing without the key", async () => {
    vi.stubEnv("AUTH_LIMIT_KEY", "");
    expect(await tooManyTries("sign_in", "ann@test.invalid")).toBeNull();
    expect(callAsVisitor).not.toHaveBeenCalled();
  });
  it("sends only keyed codes, the same for the same email and network", async () => {
    await tooManyTries("sign_in", "Ann@Test.invalid ");
    await tooManyTries("sign_in", "ann@test.invalid");
    await tooManyTries("sign_in", "bo@test.invalid");
    expect(sent(0)).toEqual(sent(1));
    expect(sent(2).p_account).not.toBe(sent(0).p_account);
    for (const name of ["p_proof", "p_visitor", "p_account"]) expect(sent(0)[name]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(vi.mocked(callAsVisitor).mock.calls)).not.toMatch(/ann|203\.0/i);
  });
  it("refuses in the same words for every kind and every email", async () => {
    answer(61);
    expect(await tooManyTries("sign_in", "ann@test.invalid")).toEqual({ error: "Too many tries. Wait about 2 minutes, then try again." });
    answer(60);
    expect(await tooManyTries("reset", "nobody@test.invalid")).toEqual({ error: "Too many tries. Wait about 1 minute, then try again." });
  });
  it("lets people in when counting fails, and logs it", async () => {
    answer({ code: "42501", message: "Not allowed." }, 401);
    expect(await tooManyTries("sign_in", "a@test.invalid")).toBeNull();
    expect(logError).toHaveBeenLastCalledWith("sign in", expect.objectContaining({ code: "42501" }));
    answer(null);
    expect(await tooManyTries("sign_up", "a@test.invalid")).toBeNull();
    expect(logError).toHaveBeenLastCalledWith("sign up", { code: "auth_limit_not_set_up" });
    vi.mocked(callAsVisitor).mockRejectedValue(new DOMException("slow", "TimeoutError"));
    expect(await tooManyTries("reset", "a@test.invalid")).toBeNull();
    expect(logError).toHaveBeenCalledTimes(3);
  });
  it("logs many tries at one account, and lets this one go on", async () => {
    answer(-1);
    expect(await tooManyTries("sign_in", "a@test.invalid")).toBeNull();
    expect(logError).toHaveBeenCalledWith("sign in", { code: "many_tries_for_one_account" });
  });
  it("believes the address only from Vercel", async () => {
    given = new Headers({ "x-forwarded-for": "203.0.113.7" });
    await tooManyTries("sign_in", "a@test.invalid");
    expect(sent().p_visitor).toBeNull();
    expect(logError).toHaveBeenCalledWith("sign in", { code: "no_visitor_address" });
    vi.stubEnv("VERCEL", "");
    given = new Headers({ "x-real-ip": "203.0.113.7" });
    await tooManyTries("sign_in", "a@test.invalid");
    given = new Headers({ "x-real-ip": "203.0.113.8" });
    await tooManyTries("sign_in", "a@test.invalid");
    expect(sent(1).p_visitor).toBe(sent(2).p_visitor);
    vi.stubEnv("COSIT_ENV", "production");
    await tooManyTries("sign_in", "a@test.invalid");
    expect(sent(3).p_visitor).toBeNull();
  });
  it("refuses a try that was passed on by another server", async () => {
    given.set("x-action-forwarded", "1");
    expect(await tooManyTries("sign_in", "a@test.invalid")).toEqual({ error: "Reload the page, then try again." });
    expect(callAsVisitor).not.toHaveBeenCalled();
  });
  it("sends the proof whose digest scripts/auth-limit-key.mjs prints, without printing the key", async () => {
    await tooManyTries("sign_in", "a@test.invalid");
    const printed = execFileSync(process.execPath, ["scripts/auth-limit-key.mjs"], { encoding: "utf8", env: { ...process.env, AUTH_LIMIT_KEY: KEY } });
    expect(printed).toContain(createHash("sha256").update(String(sent().p_proof)).digest("hex"));
    expect(printed).not.toContain(KEY);
  });
});
