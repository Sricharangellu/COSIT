import { callAsVisitor } from "@/lib/record-error";

export const dynamic = "force-dynamic";

/**
 * Whether COSIT works: this answers, the database answers, and errors are not above normal. .github/workflows/monitor.yml
 * asks every hour. The answer has no details, because everyone can open it.
 */
export async function GET() {
  const ok = await callAsVisitor("health", {}, 5000).then(async (r) => r.ok && (await r.json()) === true).catch(() => false);
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
