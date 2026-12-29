import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { textOf } from "@/lib/gmail-parse";

// Google OAuth + Gmail API calls. Read-only: the app never sends, deletes or changes mail.

export const GMAIL_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/gmail.readonly"];
export const GMAIL_STATE_COOKIE = "gmail_oauth_state";

export function gmailConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GMAIL_TOKEN_KEY);
}

function config() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("Gmail is not configured");
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  return { clientId, clientSecret, redirectUri: new URL("/auth/google/callback", site).toString() };
}

// ---------------------------------------------------------------------------
// Token encryption (AES-256-GCM). GMAIL_TOKEN_KEY is 32 random bytes, base64.
// ---------------------------------------------------------------------------
function key(): Buffer {
  const raw = Buffer.from(process.env.GMAIL_TOKEN_KEY ?? "", "base64");
  if (raw.length !== 32) throw new Error("GMAIL_TOKEN_KEY must be 32 bytes, base64-encoded");
  return raw;
}

export function encryptToken(plain: string, k: Buffer = key()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), ct].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

/** A token that cannot be read, for example after a change of the key, needs a new connection: trying again never helps. */
export function decryptToken(sealed: string, k: Buffer = key()): string {
  try {
    const [version, iv, tag, ct] = sealed.split(".");
    if (version !== "v1" || !iv || !tag || !ct) throw new Error("Unknown token format");
    const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new GmailAuthError("The stored Google token cannot be read");
  }
}

// ---------------------------------------------------------------------------
// OAuth
// ---------------------------------------------------------------------------
export function buildAuthUrl(state: string, loginHint?: string): string {
  const { clientId, redirectUri } = config();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
    ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  return url.toString();
}

/** Google gets this long per call; then the person can try again instead of waiting. */
const patience = () => AbortSignal.timeout(10_000);

export class GmailAuthError extends Error {}

/** Google's limit per minute is reached. It passes by waiting, so it is neither a failure nor a lost connection. */
export class GmailLimitError extends Error {
  override name = "GmailLimitError";
}

async function limitReached(res: Response): Promise<boolean> {
  if (res.status === 429) return true;
  if (res.status !== 403) return false;
  const body = (await res.json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null;
  return Boolean(body?.error?.errors?.some((e) => e.reason === "rateLimitExceeded" || e.reason === "userRateLimitExceeded"));
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    cache: "no-store",
    signal: patience(),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (json.error === "invalid_grant") throw new GmailAuthError("Google access was revoked or expired");
    throw new Error(`Google token request failed (${res.status})`);
  }
  return json;
}

/** Exchanges the callback code. Returns the refresh token, the Google account email and granted scopes. */
export async function exchangeCode(code: string) {
  const { clientId, clientSecret, redirectUri } = config();
  const json = await tokenRequest({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  const refreshToken = typeof json.refresh_token === "string" ? json.refresh_token : null;
  const scopes = typeof json.scope === "string" ? json.scope.split(" ") : [];
  // The ID token comes straight from Google's token endpoint over TLS, so its payload can be read directly.
  const idToken = typeof json.id_token === "string" ? json.id_token : "";
  const payload = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8") || "{}") as {
    email?: string;
    email_verified?: boolean;
  };
  return {
    refreshToken,
    accessToken: typeof json.access_token === "string" ? json.access_token : null,
    email: payload.email_verified ? payload.email?.toLowerCase() ?? null : null,
    hasGmailScope: scopes.includes("https://www.googleapis.com/auth/gmail.readonly"),
  };
}

export async function getAccessToken(refreshToken: string): Promise<string> {
  const { clientId, clientSecret } = config();
  const json = await tokenRequest({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
  });
  if (typeof json.access_token !== "string") throw new Error("Google returned no access token");
  return json.access_token;
}

/**
 * Best effort: tells Google to drop the grant so it disappears from the user's account permissions.
 * Returns whether Google confirmed that the grant is gone.
 */
export async function revokeToken(token: string): Promise<boolean> {
  const res = await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
    cache: "no-store",
    signal: patience(),
  }).catch(() => null);
  if (!res) return false;
  // "invalid_token": it was removed in the Google account before, or has expired.
  return res.ok || ((await res.json().catch(() => null)) as { error?: string } | null)?.error === "invalid_token";
}

// ---------------------------------------------------------------------------
// Gmail API
// ---------------------------------------------------------------------------
async function gmail<T>(accessToken: string, path: string, params: URLSearchParams): Promise<T> {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}?${params}`, {
    headers: { authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: patience(),
  });
  if (res.status === 401) throw new GmailAuthError("Google access expired");
  if (await limitReached(res)) throw new GmailLimitError("Google's limit per minute is reached");
  if (!res.ok) throw new Error(`Gmail API error (${res.status})`);
  return (await res.json()) as T;
}

/** Newest first. Gmail gives at most 500 ids per page. */
export async function listMessageIds(accessToken: string, q: string, max: number): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ q, maxResults: String(Math.min(500, max - ids.length)) });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await gmail<{ messages?: { id: string }[]; nextPageToken?: string }>(accessToken, "messages", params);
    ids.push(...(page.messages ?? []).map((m) => m.id));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < max);
  return ids;
}

export type GmailMessageMeta = {
  id: string;
  threadId: string;
  internalDate?: string;
  payload?: { headers?: { name: string; value: string }[] };
};

export async function getMessageMeta(accessToken: string, id: string): Promise<GmailMessageMeta> {
  const params = new URLSearchParams({ format: "metadata" });
  for (const h of ["From", "To", "Cc", "Subject", "Date", "List-Unsubscribe", "Precedence", "Auto-Submitted"]) params.append("metadataHeaders", h);
  return gmail<GmailMessageMeta>(accessToken, `messages/${encodeURIComponent(id)}`, params);
}

/** The text of one email. Only for finding contact details (recruiters.ts). Never store or log it. */
export async function getMessageText(accessToken: string, id: string): Promise<string> {
  const message = await gmail<{ payload?: Parameters<typeof textOf>[0] }>(accessToken, `messages/${encodeURIComponent(id)}`, new URLSearchParams({ format: "full" }));
  return textOf(message.payload);
}
