"use client";

import Link from "next/link";
import { switchWorkspace } from "@/app/workspace-actions";
import { Select } from "@/components/ui";

export function WorkspaceSwitcher({ current, workspaces }: { current: string; workspaces: { id: string; name: string; type: string }[] }) {
  return (
    <form action={switchWorkspace} className="mb-4 px-2">
      <label htmlFor="workspace" className="mb-1 block text-xs font-medium text-slate-500">
        Workspace
      </label>
      {/* The key makes the menu follow the page after a switch. */}
      <Select key={current} id="workspace" name="workspace" defaultValue={current} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
            {w.type === "personal" ? " (personal)" : ""}
          </option>
        ))}
      </Select>
      <Link href="/onboarding" className="mt-2 inline-block text-xs text-indigo-600 hover:underline">
        New workspace
      </Link>
    </form>
  );
}
