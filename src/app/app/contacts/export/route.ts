import { requireUser } from "@/lib/auth";
import { contactsToCsv, type ExportContact } from "@/lib/crm";
import { logError } from "@/lib/log";

/** Downloads every contact of the personal workspace. */
export async function GET() {
  const { supabase } = await requireUser();
  const contacts: ExportContact[] = [];
  // Supabase returns a limited number of rows at a time, so ask until there are no more.
  for (;;) {
    const { data, error } = await supabase
      .from("contacts")
      .select("full_name, title, email, phone, linkedin_url, contact_type, source, tags, notes, company:companies(name)")
      .order("full_name")
      .order("id")
      .range(contacts.length, contacts.length + 999)
      .returns<ExportContact[]>();
    if (error) {
      return new Response(`Your contacts could not be exported. Go back and try again. Reference: ${logError("contact export", error)}`, { status: 500 });
    }
    if (data.length === 0) break;
    contacts.push(...data);
  }
  return new Response(contactsToCsv(contacts), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="cosit-contacts.csv"',
      "Cache-Control": "no-store",
    },
  });
}
