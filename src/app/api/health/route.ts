import { env } from "@/lib/env";
import { callAsVisitor } from "@/lib/record-error";

export const dynamic = "force-dynamic";

/**
 * Whether COSIT works: this answers, the database and the sign-in service answer, and errors are not above normal. .github/workflows/monitor.yml
 * asks every hour. The answer has no details, because everyone can open it.
 */
export async function GET() {
  const checks = [
    callAsVisitor("health", {}, 5000).then(async (r) => r.ok && (await r.json()) === true),
    fetch(`${env.supabaseUrl()}/auth/v1/health`, { headers: { apikey: env.supabaseAnonKey() }, cache: "no-store", signal: AbortSignal.timeout(5000) }).then((r) => r.ok),
  ];
  const ok = (await Promise.all(checks).catch(() => [false])).every(Boolean);
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
