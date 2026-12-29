import "server-only";
import { cache } from "react";
import { DEFAULT_COOKIE_OPTIONS } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signInDown } from "@/lib/log";
import { createClient } from "@/lib/supabase/server";

/**
 * Data access entry point: returns the verified user and an RLS-scoped client,
 * or redirects to /login. When the sign-in service cannot answer, it fails, and the error page is shown. The client sees personal records only; pages of a workspace use
 * requireWorkspace. Call it at the top of every app page and server action.
 */
export const requireUser = cache(async () => {
  const jar = await cookies();
  const before = jar.getAll();
  const supabase = await createClient("personal");
  const { data, error } = await supabase.auth.getUser();
  if (signInDown(error)) {
    // The library deletes the session when renewing it was one request too many. Put it back, so that trying again works, unless it was
    // renewed first: then the cookies hold a newer session, and the old one is used up.
    const renewed = jar.getAll().some((c) => c.value && !before.some((b) => b.name === c.name && b.value === c.value));
    try {
      if (!renewed) for (const { name, value } of before) if (jar.get(name)?.value !== value) jar.set(name, value, DEFAULT_COOKIE_OPTIONS);
    } catch {
      // A page cannot change cookies, so nothing was deleted either.
    }
    throw error;
  }
  if (error || !data.user) redirect("/login");
  return { supabase, user: data.user };
});
