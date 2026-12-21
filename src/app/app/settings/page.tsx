import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import type { Profile } from "@/lib/types";
import { updateProfile } from "../actions";

export const metadata: Metadata = { title: "Profile" };

export default async function SettingsPage() {
  const { supabase, user } = await requireUser();
  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single<Profile>();
  const profile = data;

  return (
    <div className="space-y-6">
      <PageHeader title="Profile" description={user.email} />
      <Card>
        <CardTitle>About you</CardTitle>
        <ActionForm action={updateProfile} className="space-y-4" resetOnSuccess={false} successMessage="Profile saved.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="full_name">
              <Input id="full_name" name="full_name" defaultValue={profile?.full_name ?? ""} />
            </Field>
            <Field label="Headline" htmlFor="headline">
              <Input id="headline" name="headline" placeholder="Senior Power BI Developer" defaultValue={profile?.headline ?? ""} />
            </Field>
            <Field label="Location" htmlFor="location">
              <Input id="location" name="location" placeholder="Dallas, TX" defaultValue={profile?.location ?? ""} />
            </Field>
            <Field label="Work authorization" htmlFor="work_authorization" hint="Only you can see this.">
              <Input id="work_authorization" name="work_authorization" placeholder="H-1B, GC, US Citizen…" defaultValue={profile?.work_authorization ?? ""} />
            </Field>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Field label="Target rate" htmlFor="target_rate">
                <Input id="target_rate" name="target_rate" inputMode="decimal" defaultValue={profile?.target_rate ?? ""} />
              </Field>
              <Field label="Per" htmlFor="target_rate_unit">
                <Select id="target_rate_unit" name="target_rate_unit" defaultValue={profile?.target_rate_unit ?? "hourly"}>
                  <option value="hourly">Hour</option>
                  <option value="annual">Year</option>
                </Select>
              </Field>
            </div>
          </div>
          <SubmitButton>Save profile</SubmitButton>
        </ActionForm>
      </Card>
      <Card>
        <CardTitle>Plan</CardTitle>
        <p className="text-sm text-slate-700">
          You&apos;re on the <Badge tone="indigo">{(profile?.plan ?? "free").toUpperCase()}</Badge> plan. Everything is free
          during the beta. Pro and Premium (email sync, AI assistant) are coming soon.
        </p>
      </Card>
    </div>
  );
}
