import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { must } from "@/lib/query";
import { requireUser } from "@/lib/auth";
import { AddJob } from "./add-job";

export const metadata: Metadata = { title: "Add a job" };

export default async function NewJobPage({ searchParams }: { searchParams: Promise<{ by?: string | string[] }> }) {
  const { supabase } = await requireUser();
  const companies = must(await supabase.from("companies").select("id, name, kind, archived_at").order("name"));
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/jobs", label: "Jobs" }}
        title="Add a job"
        description="Add the role once. On the next screen, add each vendor that submitted you to it."
      />
      <AddJob companies={companies} byHand={(await searchParams).by === "hand"} />
    </div>
  );
}
