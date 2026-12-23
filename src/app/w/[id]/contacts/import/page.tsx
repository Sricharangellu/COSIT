import type { Metadata } from "next";
import { Card, Field, Input, PageHeader } from "@/components/ui";
import { MAX_IMPORT_ROWS } from "@/lib/crm";
import { importContacts } from "../../_crm/actions";
import { crmPage } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";

export const metadata: Metadata = { title: "Import contacts" };

export default async function ImportPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await crmPage((await params).id);
  return (
    <div className="space-y-6">
      <PageHeader back={{ href: `/w/${ctx.ws}/contacts`, label: "Contacts" }} title="Import contacts" description="From a spreadsheet saved as a CSV file." />
      <Card>
        {ctx.write ? (
          <CrmForm action={importContacts} workspace={ctx.ws} submit="Import contacts" pendingText="Importing…" reset className="space-y-4">
            <Field label="CSV file" htmlFor="file" hint={`Up to ${MAX_IMPORT_ROWS} contacts at a time.`}>
              <Input id="file" name="file" type="file" accept=".csv,text/csv" required />
            </Field>
            <div className="space-y-2 text-sm text-slate-600">
              <p>
                The first row names the columns. <strong>Name</strong> is required (or First name and Last name). You can add Company, Title,
                Email, Phone, LinkedIn, Type, Source, Tags and Notes.
              </p>
              <p>People whose email or phone number is already saved are skipped. You get a list of every row that was skipped and why.</p>
            </div>
          </CrmForm>
        ) : (
          <p className="text-sm text-slate-600">Your role can see contacts but not add them.</p>
        )}
      </Card>
    </div>
  );
}
