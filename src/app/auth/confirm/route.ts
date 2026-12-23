import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

// Handles the links in the sign-up confirmation and password reset emails.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  // Exact match only, so the link can never redirect anywhere else.
  const isReset = searchParams.get("next") === "/reset-password";
  const supabase = await createClient();

  let ok = false;
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  } else if (tokenHash && type) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
  }

  const target = request.nextUrl.clone();
  target.search = "";
  if (isReset) {
    target.pathname = ok ? "/reset-password" : "/forgot-password";
    if (!ok) target.searchParams.set("error", "link");
    return NextResponse.redirect(target);
  }
  target.pathname = ok ? "/app" : "/login";
  if (!ok) {
    // A ?code= only arrives after Supabase has already verified the email. The exchange fails when the
    // link is opened in a different browser than the one used to sign up (no PKCE verifier cookie),
    // so the account is confirmed and the user just needs to log in.
    target.searchParams.set("error", code && !searchParams.get("error") ? "confirmed" : "link");
  }
  return NextResponse.redirect(target);
}
