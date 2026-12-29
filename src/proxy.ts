import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "@/lib/content-security";
import { companiesEnabled, jobSearchEnabled } from "@/lib/env";
import { signInDown } from "@/lib/log";
import { safeNext } from "@/lib/next-path";

const SIGNED_IN = /^\/(app|workspaces|onboarding|w|invite)(\/|$)/;

// Gives every page its content security policy, and
// refreshes the Supabase session cookie and sends signed-out visitors to the login page.
// This is an optimistic check only; every page and action verifies the user again.
export async function proxy(request: NextRequest) {
  // An address can hide letters: /%6Fnboarding opens the page /onboarding.
  let path = request.nextUrl.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Not a valid address. Next.js answers it.
  }
  const policy = contentSecurityPolicy(Buffer.from(crypto.randomUUID()).toString("base64"), process.env.NODE_ENV === "development");
  // Next.js reads the code from the request's header and puts it on its own scripts.
  const proceed = () => {
    const headers = new Headers(request.headers);
    headers.set("Content-Security-Policy", policy);
    const next = NextResponse.next({ request: { headers } });
    // A resume file has a stricter policy of its own, and one set here would win. Addresses below it are ordinary "Not found" pages.
    if (!/^\/app\/resumes\/file\/[^/]+$/.test(path)) next.headers.set("Content-Security-Policy", policy);
    return next;
  };
  const unchanged = proceed();
  let response = unchanged;
  const authPage = path === "/login" || path === "/signup";
  if (!authPage && !SIGNED_IN.test(path)) return response;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  let renewed = false; // the cookies hold a new session
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        if (cookiesToSet.some((c) => c.value)) renewed = true;
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = proceed();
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

  const { data, error } = await supabase.auth.getUser();
  const unknown = signInDown(error);
  // The page asks again and shows an error if there is still no answer. The library may have deleted the session: undo that, but keep a renewed one.
  if (unknown && !renewed) response = unchanged;
  if (!data.user && !unknown && !authPage) {
    const next = safeNext(path);
    return redirectTo(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  }
  if (!companiesEnabled() && !authPage && !path.startsWith("/app")) return redirectTo("/app");
  if (!jobSearchEnabled() && ["/app/today", "/app/jobs/import", "/app/profile-facts", "/app/resumes", "/app/export"].some((p) => path === p || path.startsWith(`${p}/`))) return redirectTo("/app");
  if (data.user && authPage) return redirectTo(safeNext(request.nextUrl.searchParams.get("next")) ?? "/app");
  return response;
}

export const config = {
  // Everything but files that never change.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
