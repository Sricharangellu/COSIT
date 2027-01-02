import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { STORED_SUGGESTION, fromStored, keptSince, type StoredSuggestion } from "@/lib/gmail-suggestion-view";
import { maybe } from "@/lib/query";
import type { SavedContact } from "@/lib/recruiters";
import { dayKey } from "@/lib/timezone";
import { getTimeZone } from "@/lib/request-timezone";
import { defaultFilter, loadPageFilter } from "../../_components/page-filter";
import { all } from "../../_components/search-data";
import type { SuggestionsResult } from "../../gmail-actions";
import { SuggestionList } from "./suggestion-list";

export const metadata: Metadata = { title: "Suggested contacts" };
/** Seconds. Also for the actions on this page, which read Gmail. */
export const maxDuration = 60;

/** What earlier checks found, so that opening the page does not read Gmail again. null: this mailbox was never checked, and the page starts the first check. */
async function loadKept({ supabase, user }: Awaited<ReturnType<typeof requireUser>>): Promise<Extract<SuggestionsResult, { ok: true }> | null> {
  const [rows, contacts, connection] = await Promise.all([
    all<StoredSuggestion>((from, to) => supabase.from("gmail_suggestions").select(STORED_SUGGESTION).eq("user_id", user.id).gte("processed_at", keptSince()).order("processed_at", { ascending: false }).order("id").range(from, to)),
    all<SavedContact>((from, to) => supabase.from("contacts").select("email, full_name, phone").order("id").range(from, to)),
    supabase.from("gmail_connections").select("last_scanned_at").eq("user_id", user.id).maybeSingle<{ last_scanned_at: string | null }>(),
  ]);
  const checkedAt = maybe(connection)?.last_scanned_at ?? rows[0]?.processed_at;
  return checkedAt ? { ok: true, suggestions: fromStored(rows, contacts), more: false, checkedAt } : null;
}

export default async function SuggestionsPage() {
  const me = await requireUser();
  const [filter, timeZone, kept] = await Promise.all([loadPageFilter(me.supabase, "gmail_suggestions"), getTimeZone(), loadKept(me)]);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Suggested from Gmail"
        description="People you've emailed with who aren't in your contacts yet. Newsletters and automated senders are left out. Check the details and save the ones you want."
        back={{ href: "/app/contacts", label: "Contacts" }}
      />
      <SuggestionList kept={kept} saved={filter} initial={defaultFilter("gmail_suggestions")} today={dayKey(new Date(), timeZone)} timeZone={timeZone} />
    </div>
  );
}
