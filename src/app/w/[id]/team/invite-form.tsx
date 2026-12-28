"use client";

import { useActionState, useState, type ReactNode } from "react";
import { SubmitButton } from "@/components/action-form";
import { Input, buttonClass } from "@/components/ui";
import type { FormState } from "@/lib/validation";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export function InviteForm({ action, children }: { action: Action; children: ReactNode }) {
  const [state, formAction] = useActionState(action, {});
  const [copied, setCopied] = useState<string>();
  const link = state.link;
  return (
    <form action={formAction} noValidate className="space-y-4">
      {children}
      {state.error ? (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      {link ? (
        <div role="status" className="rounded-md bg-green-50 p-3">
          <p className="mb-2 text-sm text-green-800">{state.message}</p>
          <div className="flex gap-2">
            <Input readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(link), () => setCopied(undefined))}
            >
              {copied === link ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      ) : null}
      <SubmitButton pendingText="Creating link…">Create invitation link</SubmitButton>
    </form>
  );
}
