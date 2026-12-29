import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { logError } from "@/lib/log";
import { safeNext } from "@/lib/next-path";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const next = safeNext((await request.formData()).get("next"));
  // Only this device. Profile has a button for the others.
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) {
    // Logging out here does not need the service: the cookies are removed all the same. Check that they are.
    logError("sign out other sessions", error);
    if ((await cookies()).getAll().some((c) => c.value && /^sb-.+-auth-token(\.\d+)?$/.test(c.name)))
      return new NextResponse("COSIT couldn't log you out. You are still logged in on this device. Go back and try again.", { status: 503 });
  }
  const target = request.nextUrl.clone();
  target.pathname = "/login";
  target.search = next ? `?next=${encodeURIComponent(next)}` : "";
  return NextResponse.redirect(target, { status: 303 });
}
