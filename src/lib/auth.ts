import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Data access entry point: returns the verified user and an RLS-scoped client,
 * or redirects to /login. The client sees personal records only; pages of a workspace use
 * requireWorkspace. Call it at the top of every app page and server action.
 */
export const requireUser = cache(async () => {
  const supabase = await createClient("personal");
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) redirect("/login");
  return { supabase, user: data.user };
});
