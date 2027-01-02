import { env } from "@/lib/env";

/** Fixed names of places in the code that report an error. The database stores any other name as "other": see record_error() in supabase/migrations. */
export const PLACES = [
  "account deletion", "contact export", "export", "gmail", "gmail connect", "gmail connection save", "gmail disconnect", "gmail new contact", "gmail scan time",
  "gmail sync result", "gmail sync time", "half-saved candidate", "job search", "password reset request", "password update", "personal records",
  "resumes", "sign in", "sign out other sessions", "sign up", "workspace", "workspace records",
] as const;
export type Place = (typeof PLACES)[number];

/** Calls a database function as a visitor: with the public key, and never with someone's session. */
export function callAsVisitor(name: "record_error" | "health" | "take_auth_try", body: Record<string, string | null>, patience: number): Promise<Response> {
  return fetch(`${env.supabaseUrl()}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: env.supabaseAnonKey(), "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(patience),
  });
}

/** Lets the work finish after the answer was sent, where the host would otherwise stop the server. Without such a host it simply runs on. */
export function finishLater(work: Promise<void>): void {
  // How Vercel and other hosts offer this to Next.js. after() uses it too, but cannot be called while a page renders an error.
  const host = (globalThis as Record<symbol, { get?: () => { waitUntil?: (work: Promise<void>) => void } | undefined } | undefined>)[Symbol.for("@next/request-context")];
  host?.get?.()?.waitUntil?.(work);
}

/** Adds the error to the list in the database. Never throws: the error is in the server's log already, and people must not wait for this. */
export async function recordError(place: string, code: string, reference: string): Promise<void> {
  try {
    await callAsVisitor("record_error", { p_place: place, p_code: code, p_reference: reference }, 2000);
  } catch {
    // The database may be what is broken. The hourly check notices that.
  }
}
