import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "@/lib/env";

/**
 * Supabase client bound to the signed-in user's cookies. All queries run under RLS.
 * `workspace` ("personal" or an id) limits every query to that workspace. It never gives access: the database still
 * checks membership and role (workspaces_with in supabase/migrations).
 */
export async function createClient(workspace?: string) {
  const cookieStore = await cookies();
  return createServerClient(env.supabaseUrl(), env.supabaseAnonKey(), {
    global: workspace ? { headers: { "x-workspace": workspace } } : undefined,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component: the proxy refreshes the session instead.
        }
      },
    },
  });
}
