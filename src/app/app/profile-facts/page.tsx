import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, Details, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { FACT_KINDS, FACT_KIND_LABEL, type ProfileFact } from "@/lib/job-search";
import { addSkills, confirmFact, deleteFact, saveFact } from "../search-actions";
import { all } from "../_components/search-data";

export const metadata: Metadata = { title: "Skills and experience" };

const KINDS = FACT_KINDS.filter((k) => k !== "skill");

export default async function FactsPage() {
  const { supabase } = await requireUser();
  if (!jobSearchEnabled()) redirect("/app");
  const facts = await all<ProfileFact>((from, to) => supabase.from("profile_facts").select("*").order("created_at").order("id").range(from, to));
  const skills = facts.filter((f) => f.kind === "skill").sort((a, b) => a.title.localeCompare(b.title));
  const waiting = facts.filter((f) => !f.confirmed_at).length;
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/settings", label: "Settings" }}
        title="Skills and experience"
        description={`Scores use only what you confirmed here.${waiting ? ` ${waiting} not confirmed yet.` : ""}`}
      />
      <Card>
        <CardTitle>Skills ({skills.length})</CardTitle>
        {skills.length ? (
          <ul className="mb-5 flex flex-wrap gap-2">
            {skills.map((f) => (
              <li key={f.id} className="flex items-center gap-2 rounded-full bg-slate-100 py-1 pr-1 pl-3 text-sm">
                {f.title}
                {f.confirmed_at ? null : <ConfirmFact fact={f} />}
                <ActionForm action={deleteFact} resetOnSuccess={false}>
                  <input type="hidden" name="id" value={f.id} />
                  <button type="submit" aria-label={`Remove ${f.title}`} className="rounded-full px-2 text-slate-500 hover:bg-slate-200 hover:text-red-700">
                    ×
                  </button>
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : null}
        <ActionForm action={addSkills} className="space-y-4">
          <Field label="Add skills" htmlFor="skills" hint="Separate them with commas or new lines.">
            <Textarea id="skills" name="skills" placeholder="Python, SQL, Power BI" />
          </Field>
          <ConfirmBox id="skills-confirm" />
          <SubmitButton>Add skills</SubmitButton>
        </ActionForm>
      </Card>

      {KINDS.map((kind) => {
        const mine = facts.filter((f) => f.kind === kind);
        if (!mine.length) return null;
        return (
          <Card key={kind}>
            <CardTitle>{FACT_KIND_LABEL[kind]}</CardTitle>
            <ul className="divide-y divide-slate-100">
              {mine.map((f) => (
                <li key={f.id} className="space-y-2 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium wrap-anywhere">{f.title}</p>
                    {f.confirmed_at ? <Badge tone="green">Confirmed</Badge> : <Badge tone="amber">Not confirmed</Badge>}
                    {f.origin === "ai" ? <Badge>Suggested by AI</Badge> : null}
                    {f.confirmed_at ? null : <ConfirmFact fact={f} />}
                  </div>
                  {f.details ? <p className="text-sm whitespace-pre-wrap wrap-anywhere text-slate-700">{f.details}</p> : null}
                  {f.skills.length ? <p className="text-sm text-slate-600">Shows: {f.skills.join(", ")}</p> : null}
                  {f.evidence ? <p className="text-sm wrap-anywhere text-slate-600">Can be checked: {f.evidence}</p> : null}
                  <details>
                    <summary className="cursor-pointer text-sm text-indigo-700">Edit<span className="sr-only"> {f.title}</span></summary>
                    <div className="mt-3 space-y-4">
                      <ActionForm requireChanges action={saveFact} resetOnSuccess={false} className="space-y-4">
                        <input type="hidden" name="id" value={f.id} />
                        <FactFields value={f} />
                        <SubmitButton>Save</SubmitButton>
                      </ActionForm>
                      <ConfirmButton action={deleteFact} fields={{ id: f.id }} label="Remove" confirmText="Remove this from your profile?" ariaLabel={`Remove ${f.title}`} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}

      <Details summary="Add a project, job, education or certificate" open={facts.length === skills.length}>
        <ActionForm action={saveFact} className="space-y-4">
          <FactFields />
          <SubmitButton>Add</SubmitButton>
        </ActionForm>
      </Details>
      <p className="text-sm text-slate-600">
        Target roles, level and years are in your <Link href="/app/settings#looking-for" className="text-indigo-600 hover:underline">Profile</Link>.
      </p>
    </div>
  );
}

function ConfirmFact({ fact }: { fact: ProfileFact }) {
  return (
    <ActionForm action={confirmFact} resetOnSuccess={false}>
      <input type="hidden" name="id" value={fact.id} />
      <SubmitButton variant="secondary" className="px-2 py-0.5 text-xs">Confirm<span className="sr-only"> {fact.title}</span></SubmitButton>
    </ActionForm>
  );
}

function ConfirmBox({ id }: { id: string }) {
  return (
    <label htmlFor={id} className="flex items-start gap-2 text-sm text-slate-700">
      <input id={id} type="checkbox" name="$confirm" value="yes" className="mt-0.5 size-4" />
      This is true, and I can explain it in an interview.
    </label>
  );
}

function FactFields({ value }: { value?: ProfileFact }) {
  const p = value?.id ?? "new";
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type" htmlFor={`${p}-kind`}>
          <Select id={`${p}-kind`} name="kind" defaultValue={value?.kind ?? "project"}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {FACT_KIND_LABEL[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Title" htmlFor={`${p}-title`}>
          <Input id={`${p}-title`} name="title" placeholder="Sales forecast dashboard" defaultValue={value?.title ?? ""} required />
        </Field>
        <Field label="What you did" htmlFor={`${p}-details`} className="sm:col-span-2">
          <Textarea id={`${p}-details`} name="details" defaultValue={value?.details ?? ""} />
        </Field>
        <Field label="Skills it shows" htmlFor={`${p}-skills`} hint="Separate them with commas.">
          <Input id={`${p}-skills`} name="skills" defaultValue={value?.skills.join(", ") ?? ""} />
        </Field>
        <Field label="Where it can be checked" htmlFor={`${p}-evidence`} hint="A link, a certificate number or a reference.">
          <Input id={`${p}-evidence`} name="evidence" defaultValue={value?.evidence ?? ""} />
        </Field>
      </div>
      <ConfirmBox id={`${p}-confirm`} />
    </>
  );
}
