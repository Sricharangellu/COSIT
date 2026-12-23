/** Where to go after signing in. Only invitation links are accepted, so it can never lead to another site. */
export function safeNext(value: unknown): string | null {
  return typeof value === "string" && /^\/invite\/[0-9a-f]{64}$/.test(value) ? value : null;
}
