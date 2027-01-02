// Which environment this is, and whether its settings make sense. No imports: next.config.ts uses it too.

type Settings = Record<string, string | undefined>;
export type Environment = "production" | "test" | "local";

/** COSIT_ENV decides. Without it, Vercel's own word: its previews count as a test environment. */
export function environmentOf(s: Settings): Environment {
  if (s.COSIT_ENV === "production" || s.COSIT_ENV === "test" || s.COSIT_ENV === "local") return s.COSIT_ENV;
  return s.VERCEL_ENV === "production" ? "production" : s.VERCEL_ENV === "preview" ? "test" : "local";
}

/** Supabase's keys that skip every access rule. */
const isSecretKey = (key: string) => key.startsWith("sb_secret_") || Buffer.from(key.split(".")[1] ?? "", "base64url").toString().includes('"service_role"');

/** What is wrong with the settings of a live site. Names settings only, never their values. */
export function settingProblems(s: Settings): string[] {
  const problems: string[] = [];
  if (s.COSIT_ENV && !["production", "test", "local"].includes(s.COSIT_ENV)) problems.push("COSIT_ENV must be production, test or local");
  // Otherwise one wrong setting would switch off the checks below on the live site.
  else if (s.VERCEL_ENV === "production" && s.COSIT_ENV && s.COSIT_ENV !== "production") problems.push("COSIT_ENV must be production, or empty, on the live site");
  if (isSecretKey(s.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "")) problems.push("NEXT_PUBLIC_SUPABASE_ANON_KEY is a secret key, which every visitor could read. Use the anon or publishable key");
  const google = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GMAIL_TOKEN_KEY"];
  const missing = google.filter((name) => !s[name]);
  if (missing.length > 0 && missing.length < google.length) problems.push(`Gmail is half set up. Also set ${missing.join(" and ")}, or remove the others`);
  if (s.GMAIL_TOKEN_KEY && Buffer.from(s.GMAIL_TOKEN_KEY, "base64").length !== 32) problems.push("GMAIL_TOKEN_KEY must be 32 bytes in base64");
  if (s.AUTH_LIMIT_KEY && Buffer.from(s.AUTH_LIMIT_KEY, "base64").length !== 32) problems.push("AUTH_LIMIT_KEY must be 32 bytes in base64");
  if (environmentOf(s) === "production") {
    for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SITE_URL"]) {
      const value = s[name] ?? "";
      if (!value) problems.push(`${name} is missing`);
      else if (!URL.canParse(value) || new URL(value).protocol !== "https:" || /^(localhost|127\.|\[::1\])/.test(new URL(value).hostname)) problems.push(`${name} must be a public https:// address`);
    }
    if (!s.NEXT_PUBLIC_SUPABASE_ANON_KEY) problems.push("NEXT_PUBLIC_SUPABASE_ANON_KEY is missing");
  }
  return problems;
}

/** Stops the build, so that the version that is live stays live. */
export function checkSettings(s: Settings): void {
  const problems = settingProblems(s);
  if (problems.length) throw new Error(`COSIT cannot be built with these settings:\n- ${problems.join("\n- ")}`);
  // No reason to stop: without the key, COSIT works as it did before the limits existed.
  if (environmentOf(s) === "production" && !s.AUTH_LIMIT_KEY) console.warn("AUTH_LIMIT_KEY is not set, so COSIT itself does not limit sign-in tries. See docs/engineering/RUNBOOK.md.");
}
