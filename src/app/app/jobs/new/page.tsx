import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import type { Company } from "@/lib/types";
import { jobSearchEnabled } from "@/lib/env";
import { createJob } from "../../actions";
import { addJob } from "../../search-actions";
import { JobFields } from "../../_components/fields";

export const metadata: Metadata = { title: "Add a job" };

export default async function NewJobPage() {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("companies").select("id, name, kind").order("name");
  const companies = (data ?? []) as Company[];
  const search = jobSearchEnabled();
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/jobs", label: "Jobs" }}
        title="Add a job"
        description={
          search
            ? "Paste the description, and COSIT reads the skills and years it asks for."
            : "Add the role once. On the next screen, add each vendor that submitted you to it."
        }
      />
      <Card>
        <ActionForm action={search ? addJob : createJob} className="space-y-4" resetOnSuccess={false}>
          <JobFields companies={companies} search={search} />
          {!search && companies.every((c) => c.kind === "vendor") ? (
            <p className="text-xs text-slate-500">
              Tip: add the end client under Vendors &amp; companies (type &quot;End client&quot;) to link it here.
            </p>
          ) : null}
          <div className="flex gap-2">
            <SubmitButton>Save job</SubmitButton>
            <Link href="/app/jobs" className={buttonClass.secondary}>
              Cancel
            </Link>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
