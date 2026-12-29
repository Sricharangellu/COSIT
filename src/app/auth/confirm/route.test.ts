import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const auth = vi.hoisted(() => ({ exchangeCodeForSession: vi.fn(), verifyOtp: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));

const invite = `/invite/${"a".repeat(64)}`;
const open = async (query: Record<string, string>) =>
  (await GET(new NextRequest(`https://app.test/auth/confirm?${new URLSearchParams(query)}`))).headers.get("location");

beforeEach(() => {
  vi.resetAllMocks();
  auth.exchangeCodeForSession.mockResolvedValue({ error: null });
  auth.verifyOtp.mockResolvedValue({ error: null });
});

it("signs in with a code, and goes on to the invitation", async () => {
  expect(await open({ code: "abc" })).toBe("https://app.test/app");
  expect(auth.exchangeCodeForSession).toHaveBeenCalledWith("abc");
  expect(await open({ code: "abc", next: invite })).toBe(`https://app.test${invite}`);
});

it("a code from another browser leads to the login page, which keeps the invitation", async () => {
  auth.exchangeCodeForSession.mockResolvedValue({ error: new Error("no verifier") });
  expect(await open({ code: "abc" })).toBe("https://app.test/login?error=confirmed");
  expect(await open({ code: "abc", next: invite })).toBe(`https://app.test/login?next=${encodeURIComponent(invite)}&error=confirmed`);
});

it("a link without a code, or with an error, is refused", async () => {
  expect(await open({ error: "access_denied" })).toBe("https://app.test/login?error=link");
  expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
});

// Anyone could send such a link with a token of their own account, and the person would add their data there.
it("a link with a token signs nobody in", async () => {
  for (const type of ["signup", "recovery", "magiclink", "email"]) expect(await open({ token_hash: "theirs", type })).toBe("https://app.test/login?error=link");
  expect(auth.verifyOtp).not.toHaveBeenCalled();
});

it("never leads to another site", async () => {
  for (const next of ["https://evil.test", "//evil.test", "/\\evil.test", "/app/../..//evil.test", `${invite}/../../evil`]) expect(await open({ code: "abc", next })).toBe("https://app.test/app");
});
