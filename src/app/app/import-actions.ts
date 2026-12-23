"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { parseCsv } from "@/lib/csv";
import { contactSchema, type FormState } from "@/lib/validation";

const MAX_ROWS = 500;

export async function importContacts(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > 500_000) return { error: "That file is over 500 KB." };

  const [header = [], ...rows] = parseCsv(await file.text());
  const columns = header.map((h) => h.trim().toLowerCase());
  if (!columns.includes("name")) return { error: 'The first row needs a "name" column.' };
  if (rows.length > MAX_ROWS) return { error: `Import up to ${MAX_ROWS} rows at a time.` };

  const { data: existing } = await supabase.from("contacts").select("email").not("email", "is", null);
  const seen = new Set((existing ?? []).map((c) => String(c.email).toLowerCase()));
  const inserts = [];
  let skipped = 0;
  for (const row of rows) {
    const cell = (name: string) => row[columns.indexOf(name)] ?? "";
    const parsed = contactSchema.safeParse({
      full_name: cell("name"),
      title: cell("title"),
      email: cell("email"),
      phone: cell("phone"),
      linkedin_url: cell("linkedin"),
      notes: cell("notes"),
    });
    const email = parsed.data?.email?.toLowerCase();
    if (!parsed.success || (email && seen.has(email))) {
      skipped++;
      continue;
    }
    if (email) seen.add(email);
    inserts.push({ ...parsed.data, user_id: user.id });
  }

  if (inserts.length) {
    const { error } = await supabase.from("contacts").insert(inserts);
    if (error) return { error: "Import failed. Nothing was saved." };
  }
  revalidatePath("/app", "layout");
  return { ok: true, message: `Imported ${inserts.length}, skipped ${skipped} (duplicate or invalid).` };
}
