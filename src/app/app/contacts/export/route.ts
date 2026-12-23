import { requireUser } from "@/lib/auth";
import { toCsv } from "@/lib/csv";

export async function GET() {
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("contacts")
    .select("full_name, title, email, phone, linkedin_url, notes")
    .order("full_name");
  if (error) return new Response("Export failed", { status: 500 });
  const rows = (data ?? []).map((c) => [c.full_name, c.title, c.email, c.phone, c.linkedin_url, c.notes]);
  return new Response(toCsv([["name", "title", "email", "phone", "linkedin", "notes"], ...rows]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="contacts.csv"',
      "Cache-Control": "no-store",
    },
  });
}
