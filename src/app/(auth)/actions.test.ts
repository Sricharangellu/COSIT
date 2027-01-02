import { AuthApiError, AuthRetryableFetchError, createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { requestPasswordReset, signIn, signUp, updatePassword } from "./actions";

const signInWithPassword = vi.hoisted(() => vi.fn());
const tooManyTries = vi.hoisted(() => vi.fn(async (): Promise<object | null> => null));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth-limit", () => ({ tooManyTries }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { signInWithPassword } }) }));
vi.mock("@/lib/record-error", () => ({ recordError: vi.fn(), finishLater: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => void (log = vi.spyOn(console, "error").mockImplementation(() => {})));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const attempt = (error: Error) => {
  signInWithPassword.mockResolvedValue({ error });
  return send();
};
const send = () => {
  const data = new FormData();
  data.set("email", "ann@x.test");
  data.set("password", "secret words");
  return signIn({}, data);
};

it("blames the password only when it was wrong", async () => {
  expect(await attempt(new AuthApiError("Invalid login credentials", 400, "invalid_credentials"))).toEqual({ error: "Email or password is incorrect." });
  // Supabase says this without looking at the password, so it would tell strangers that the account exists.
  expect(await attempt(new AuthApiError("User is banned", 400, "user_banned"))).toEqual({ error: "Email or password is incorrect." });
  expect((await attempt(new AuthApiError("x", 400, "email_not_confirmed"))).error).toMatch(/Confirm your email/);
  expect(log).not.toHaveBeenCalled();
});

it("says that sign-in is not working, and logs it without anything personal", async () => {
  const failures = [
    [new AuthRetryableFetchError("ann@x.test: fetch failed", 0), "AuthRetryableFetchError"],
    [new AuthApiError("ann@x.test: slow down", 429, "over_request_rate_limit"), "over_request_rate_limit"],
  ] as const;
  for (const [failure, code] of failures) {
    log.mockClear();
    expect((await attempt(failure)).error).toMatch(/^Sign-in isn't working right now\./);
    expect(JSON.parse(String(log.mock.calls[0]))).toMatchObject({ place: "sign in", code });
    expect(String(log.mock.calls)).not.toMatch(/ann|secret/);
  }
});

it("recognizes a wrong password in both forms in which Supabase reports it, and never guesses one", async () => {
  const answered = async (body: object, headers = {}) => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status: 400, headers }));
    const { auth } = createClient("https://db.test", "public", { auth: { persistSession: false } });
    signInWithPassword.mockImplementation((data) => auth.signInWithPassword(data));
    return (await send()).error;
  };
  const wrong = "Email or password is incorrect.";
  expect(await answered({ code: "invalid_credentials", message: "x" }, { "x-supabase-api-version": "2024-01-01" })).toBe(wrong);
  expect(await answered({ code: 400, error_code: "invalid_credentials", msg: "x" })).toBe(wrong);
  expect(await answered({ msg: "x" })).toMatch(/isn't working right now/);
});

it("asks the sign-in service nothing once there were too many tries", async () => {
  const reached = vi.fn();
  vi.stubGlobal("fetch", reached);
  signInWithPassword.mockClear();
  tooManyTries.mockResolvedValue({ error: "Too many tries." });
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(values)) data.set(name, value);
    return data;
  };
  const email = "ann@x.test";
  const password = "correct horse 1";
  for (const [action, kind, account, values] of [
    [signIn, "sign_in", email, { email, password }],
    [signUp, "sign_up", email, { email, password, full_name: "Ann" }],
    [requestPasswordReset, "reset", email, { email }],
    [updatePassword, "reset_link", null, { password, confirm_password: password, access_token: "a", refresh_token: "r" }],
  ] as const) {
    expect(await action({}, form(values))).toEqual({ error: "Too many tries." });
    expect(tooManyTries).toHaveBeenLastCalledWith(kind, account);
  }
  tooManyTries.mockResolvedValue(null);
  expect(reached).not.toHaveBeenCalled();
  expect(signInWithPassword).not.toHaveBeenCalled();
});
