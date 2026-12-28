import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field, Input, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { MAX_IMPORT_JOBS } from "@/lib/job-import";
import { importJobs } from "../../search-actions";

export const metadata: Metadata = { title: "Import jobs" };

export default async function ImportJobsPage() {
  await requireUser();
  if (!jobSearchEnabled()) redirect("/app");
  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/app/jobs", label: "Jobs" }} title="Import jobs" description="From a spreadsheet saved as a CSV file." />
      <Card>
        <ActionForm action={importJobs} className="space-y-4">
          <Field label="CSV file" htmlFor="file" hint={`Up to ${MAX_IMPORT_JOBS} jobs and 2.5 MB at a time.`}>
            <Input id="file" name="file" type="file" accept=".csv,text/csv" required />
          </Field>
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              The first row names the columns. <strong>Title</strong> and <strong>Company</strong> are required. You can add Location, Work mode,
              Employment type, URL, Source, Salary, Date posted, Description, Required skills, Preferred skills, Min years and Stage.
            </p>
            <p>Jobs you already have are skipped, and you see why. Skills are read from the description when the file does not list them.</p>
          </div>
          <SubmitButton pendingText="Importing…">Import jobs</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
