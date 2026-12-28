import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Logo } from "@/components/logo";
import { Card, Field, Input } from "@/components/ui";
import { listWorkspaces } from "@/lib/workspace";
import { createWorkspace } from "../workspace-actions";

export const metadata: Metadata = { title: "Create a workspace" };

export default async function Onboarding() {
  const workspaces = await listWorkspaces();
  const hasPersonal = workspaces.some((w) => w.type === "personal");
  const choices = [
    { value: "personal", title: "Just me", text: "Nobody else can see it." },
    { value: "organization", title: "My company", text: "For a team. You invite people and choose what each can see." },
  ].filter((c) => c.value !== "personal" || !hasPersonal);
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-12">
      <Logo />
      <h1 className="mt-8 mb-6 text-2xl font-semibold tracking-tight">Create a workspace</h1>
      <Card>
        <ActionForm action={createWorkspace} className="space-y-5" resetOnSuccess={false}>
          <fieldset className="space-y-3">
            <legend className="mb-2 text-sm font-medium text-slate-700">Who is it for?</legend>
            {choices.map((c, i) => (
              <label key={c.value} className="flex cursor-pointer gap-3 rounded-md p-3 ring-1 ring-slate-300 has-checked:bg-indigo-50 has-checked:ring-2 has-checked:ring-indigo-600">
                <input type="radio" name="type" value={c.value} defaultChecked={i === 0} className="mt-1" />
                <span>
                  <span className="block text-sm font-medium">{c.title}</span>
                  <span className="block text-sm text-slate-600">{c.text}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <Field label="Workspace name" htmlFor="name" hint="For example, your own name or your company's name.">
            <Input id="name" name="name" maxLength={120} required />
          </Field>
          <SubmitButton pendingText="Creating…">Create workspace</SubmitButton>
        </ActionForm>
      </Card>
      <div className="mt-6 flex justify-between text-sm text-slate-600">
        {workspaces.length ? <Link href="/workspaces">Back to your workspace</Link> : <Link href="/app">Back to your job search</Link>}
        <form action="/auth/signout" method="post">
          <button>Log out</button>
        </form>
      </div>
    </main>
  );
}
