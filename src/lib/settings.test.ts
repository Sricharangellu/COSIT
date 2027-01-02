import { describe, expect, it, vi } from "vitest";
import { checkSettings, environmentOf, settingProblems } from "./settings";

const live = { VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SITE_URL: "https://cosit.example", NEXT_PUBLIC_SUPABASE_ANON_KEY: "k" };
const gmail = { GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b", GMAIL_TOKEN_KEY: Buffer.alloc(32, 1).toString("base64") };

describe("environmentOf", () => {
  it("believes COSIT_ENV, then Vercel", () => {
    expect(environmentOf({})).toBe("local");
    expect(environmentOf({ VERCEL_ENV: "preview" })).toBe("test");
    expect(environmentOf({ VERCEL_ENV: "production" })).toBe("production");
    expect(environmentOf({ VERCEL_ENV: "production", COSIT_ENV: "test" })).toBe("test");
  });
});

describe("settingProblems", () => {
  it("accepts complete settings, with and without Gmail", () => {
    expect(settingProblems(live)).toEqual([]);
    expect(settingProblems({ ...live, ...gmail })).toEqual([]);
    expect(settingProblems({})).toEqual([]);
  });
  it.each([
    [{ NEXT_PUBLIC_SITE_URL: undefined }, "NEXT_PUBLIC_SITE_URL is missing"],
    [{ NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }, "NEXT_PUBLIC_SITE_URL must be a public"],
    [{ NEXT_PUBLIC_SITE_URL: "https://localhost" }, "NEXT_PUBLIC_SITE_URL must be a public"],
    [{ NEXT_PUBLIC_SUPABASE_URL: "x.supabase.co" }, "NEXT_PUBLIC_SUPABASE_URL must be a public"],
    [{ NEXT_PUBLIC_SUPABASE_ANON_KEY: "" }, "NEXT_PUBLIC_SUPABASE_ANON_KEY is missing"],
    [{ ...gmail, GMAIL_TOKEN_KEY: undefined }, "Also set GMAIL_TOKEN_KEY"],
    [{ ...gmail, GMAIL_TOKEN_KEY: "c2hvcnQ=" }, "GMAIL_TOKEN_KEY must be 32 bytes"],
    [{ AUTH_LIMIT_KEY: "c2hvcnQ=" }, "AUTH_LIMIT_KEY must be 32 bytes"],
    [{ COSIT_ENV: "prod" }, "COSIT_ENV must be"],
    [{ COSIT_ENV: "local", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }, "COSIT_ENV must be production"],
    [{ NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_invented" }, "is a secret key"],
    [{ NEXT_PUBLIC_SUPABASE_ANON_KEY: `x.${Buffer.from('{"role":"service_role"}').toString("base64url")}.y` }, "is a secret key"],
  ])("refuses %o", (change, message) => {
    const problems = settingProblems({ ...live, ...change });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(message);
  });
  it("never repeats a value", () => {
    expect(() => checkSettings({ ...live, ...gmail, GMAIL_TOKEN_KEY: "SECRET-VALUE" })).toThrow(/^(?!.*SECRET-VALUE)[\s\S]*GMAIL_TOKEN_KEY/);
  });
  it("only warns when sign-in tries are not limited on the live site", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    checkSettings({ ...live, AUTH_LIMIT_KEY: Buffer.alloc(32, 1).toString("base64") });
    checkSettings({});
    expect(warn).not.toHaveBeenCalled();
    checkSettings(live);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
