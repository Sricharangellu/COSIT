function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing environment variable ${name}. Copy .env.example to .env.local and fill it in.`);
  }
  return value;
}

// NEXT_PUBLIC_* values must be referenced literally so Next.js can inline them.
export const env = {
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL),
  supabaseAnonKey: () =>
    required("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  siteUrl: () => process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  supportEmail: () => process.env.NEXT_PUBLIC_SUPPORT_EMAIL || null,
};

/**
 * Whether people can open and create workspaces: teams, recruiting and finance. Off unless COSIT_COMPANIES=on, because
 * COSIT launches to job seekers first. This only hides features; access rules in the database apply either way.
 */
export const companiesEnabled = () => process.env.COSIT_COMPANIES === "on";

/**
 * Stages before applying, the Today page and the wider dashboard. Off unless COSIT_JOB_SEARCH=on. Turn it on only after
 * 20261227000000_job_search.sql ran on that database.
 */
export const jobSearchEnabled = () => process.env.COSIT_JOB_SEARCH === "on";
