"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import type { FormState } from "@/lib/validation";
import { storePageFilter } from "./_components/page-filter";

/** Remembers the date filter of the Contacts page and shows the page with it. */
export async function filterContacts(period: string, field: string): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!(await storePageFilter(supabase, "contacts", { period, field }))) return { error: "The filter was not applied. Check the dates and try again." };
  revalidatePath("/app/contacts");
  return { ok: true };
}
