import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/next-path";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const next = safeNext((await request.formData()).get("next"));
  // Only this device. Profile has a button for the others.
  await supabase.auth.signOut({ scope: "local" });
  const target = request.nextUrl.clone();
  target.pathname = "/login";
  target.search = next ? `?next=${encodeURIComponent(next)}` : "";
  return NextResponse.redirect(target, { status: 303 });
}
