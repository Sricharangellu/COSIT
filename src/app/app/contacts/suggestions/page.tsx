import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayKey } from "@/lib/timezone";
import { getTimeZone } from "@/lib/request-timezone";
import { defaultFilter, loadPageFilter } from "../../_components/page-filter";
import { SuggestionList } from "./suggestion-list";

export const metadata: Metadata = { title: "Suggested contacts" };
/** Seconds. Also for the actions on this page, which read Gmail. */
export const maxDuration = 60;

export default async function SuggestionsPage() {
  const { supabase } = await requireUser();
  const [filter, timeZone] = await Promise.all([loadPageFilter(supabase, "gmail_suggestions"), getTimeZone()]);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Suggested from Gmail"
        description="People you've emailed with who aren't in your contacts yet. Newsletters and automated senders are left out. Check the details and save the ones you want."
        back={{ href: "/app/contacts", label: "Contacts" }}
      />
      <SuggestionList saved={filter} initial={defaultFilter("gmail_suggestions")} today={dayKey(new Date(), timeZone)} timeZone={timeZone} />
    </div>
  );
}
