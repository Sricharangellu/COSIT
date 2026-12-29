import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { SuggestionList } from "./suggestion-list";

export const metadata: Metadata = { title: "Suggested contacts" };
/** Seconds. Also for the actions on this page, which read Gmail. */
export const maxDuration = 60;

export default async function SuggestionsPage() {
  await requireUser();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Suggested from Gmail"
        description="People you've emailed with in the last 90 days who aren't in your contacts yet. Recruiters come first, newsletters and automated senders are left out. Check the details and save the ones you want."
        back={{ href: "/app/contacts", label: "Contacts" }}
      />
      <SuggestionList />
    </div>
  );
}
