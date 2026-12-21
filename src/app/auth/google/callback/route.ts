import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { GMAIL_STATE_COOKIE, encryptToken, exchangeCode, gmailConfigured, revokeToken } from "@/lib/gmail";

function back(request: NextRequest, status: string) {
  const url = request.nextUrl.clone();
  url.pathname = "/app/settings";
  url.search = "";
  url.searchParams.set("gmail", status);
  return NextResponse.redirect(url);
}

function sameState(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// Google redirects here after the user approves (or cancels) read-only Gmail access.
export async function GET(request: NextRequest) {
  const { supabase, user } = await requireUser();
  if (!gmailConfigured()) return back(request, "error");

  const cookieStore = await cookies();
  const expected = cookieStore.get(GMAIL_STATE_COOKIE)?.value ?? "";
  cookieStore.delete({ name: GMAIL_STATE_COOKIE, path: "/auth/google" });

  const params = request.nextUrl.searchParams;
  const state = params.get("state") ?? "";
  if (!expected || !sameState(state, expected) || !expected.endsWith(`.${user.id}`)) return back(request, "error");
  if (params.get("error")) return back(request, "cancelled");
  const code = params.get("code");
  if (!code) return back(request, "error");

  try {
    const result = await exchangeCode(code);
    if (!result.hasGmailScope) {
      if (result.accessToken) await revokeToken(result.accessToken);
      return back(request, "scope");
    }
    if (!result.refreshToken || !result.email) return back(request, "error");

    const { error } = await supabase.from("gmail_connections").upsert({
      user_id: user.id,
      google_email: result.email,
      refresh_token_enc: encryptToken(result.refreshToken),
      connected_at: new Date().toISOString(),
      last_synced_at: null,
      last_error: null,
    });
    if (error) {
      console.error("gmail connection save failed", error);
      await revokeToken(result.refreshToken);
      return back(request, "error");
    }
  } catch (e) {
    console.error("gmail connect failed", e instanceof Error ? e.message : e);
    return back(request, "error");
  }
  return back(request, "connected");
}
