import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { GMAIL_STATE_COOKIE, buildAuthUrl, gmailConfigured } from "@/lib/gmail";

// Starts "Connect Gmail": sends the signed-in user to Google's consent screen.
export async function GET() {
  const { user } = await requireUser();
  if (!gmailConfigured()) return NextResponse.json({ error: "Gmail is not configured" }, { status: 404 });

  // The state ties the callback to this browser and this user (CSRF protection).
  const state = `${randomBytes(24).toString("base64url")}.${user.id}`;
  const cookieStore = await cookies();
  cookieStore.set(GMAIL_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/auth/google",
    maxAge: 600,
  });
  return NextResponse.redirect(buildAuthUrl(state, user.email ?? undefined));
}
