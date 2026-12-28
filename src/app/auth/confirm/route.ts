import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { safeNext } from "@/lib/next-path";
import { createClient } from "@/lib/supabase/server";

// Handles the link in the sign-up confirmation email.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const supabase = await createClient();

  let ok = false;
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  } else if (tokenHash && type) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
  }

  const target = request.nextUrl.clone();
  target.search = "";
  const next = safeNext(searchParams.get("next"));
  target.pathname = ok ? (next ?? "/app") : "/login";
  if (!ok) {
    if (next) target.searchParams.set("next", next);
    // A ?code= only arrives after Supabase has already verified the email. The exchange fails when the
    // link is opened in a different browser than the one used to sign up (no PKCE verifier cookie),
    // so the account is confirmed and the user just needs to log in.
    target.searchParams.set("error", code && !searchParams.get("error") ? "confirmed" : "link");
  }
  return NextResponse.redirect(target);
}
