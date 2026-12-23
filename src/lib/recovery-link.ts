export type RecoveryTokens = { access_token: string; refresh_token: string };

/** The session that Supabase puts after the # of a password reset link, or null when the link was refused. */
export function readRecoveryLink(hash: string): RecoveryTokens | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  return params.get("type") === "recovery" && access_token && refresh_token ? { access_token, refresh_token } : null;
}
