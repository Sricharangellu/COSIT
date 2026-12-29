import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/next-path";
import { createClient } from "@/lib/supabase/server";

// Handles the link in the sign-up confirmation email. It accepts only a code, which works in the browser that signed up. A link with a
// token would work anywhere, so someone could send a link that signs other people in to the sender's account.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const ok = code ? !(await (await createClient()).auth.exchangeCodeForSession(code)).error : false;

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
