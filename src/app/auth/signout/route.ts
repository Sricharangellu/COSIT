import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { logError } from "@/lib/log";
import { safeNext } from "@/lib/next-path";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const next = safeNext((await request.formData()).get("next"));
  const { error } = await supabase.auth.signOut();
  if (error) {
    // The other devices may still be logged in. This one does not need the service: its cookies are removed first.
    logError("sign out other sessions", error);
    await supabase.auth.signOut({ scope: "local" });
    if ((await cookies()).getAll().some((c) => c.value && /^sb-.+-auth-token(\.\d+)?$/.test(c.name)))
      return new NextResponse("COSIT couldn't log you out. You are still logged in on this device. Go back and try again.", { status: 503 });
  }
  const target = request.nextUrl.clone();
  target.pathname = "/login";
  target.search = next ? `?next=${encodeURIComponent(next)}` : "";
  return NextResponse.redirect(target, { status: 303 });
}
