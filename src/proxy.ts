import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { companiesEnabled, jobSearchEnabled } from "@/lib/env";
import { safeNext } from "@/lib/next-path";

// Refreshes the Supabase session cookie and sends signed-out visitors to the login page.
// This is an optimistic check only; every page and action verifies the user again.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  const redirectTo = (path: string) => {
    const redirect = NextResponse.redirect(new URL(path, request.url));
    // Keep a session cookie that was refreshed or cleared just now.
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  };

  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const authPage = path === "/login" || path === "/signup";
  if (!data.user && !authPage) {
    const next = safeNext(path);
    return redirectTo(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  }
  if (!companiesEnabled() && !authPage && !path.startsWith("/app")) return redirectTo("/app");
  if (!jobSearchEnabled() && ["/app/today", "/app/jobs/import", "/app/profile-facts", "/app/resumes", "/app/export"].some((p) => path === p || path.startsWith(`${p}/`))) return redirectTo("/app");
  if (data.user && authPage) return redirectTo(safeNext(request.nextUrl.searchParams.get("next")) ?? "/app");
  return response;
}

export const config = {
  matcher: ["/app/:path*", "/workspaces", "/onboarding", "/w/:path*", "/invite/:path*", "/login", "/signup"],
};
