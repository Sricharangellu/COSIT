"use client";

import { useState, type ReactNode } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Input, buttonClass } from "@/components/ui";
import type { FormState } from "@/lib/validation";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export function InviteForm({ action, children }: { action: Action; children: ReactNode }) {
  const [sent, setSent] = useState<FormState>({});
  const [copied, setCopied] = useState<string>();
  const link = sent.link;
  const create: Action = async (state, formData) => {
    const result = await action(state, formData);
    if (result.ok) setSent(result); // a link is shown only once, so a failed next one must not remove it
    return { ...result, message: undefined }; // shown below, with the link
  };
  return (
    <ActionForm action={create} className="space-y-4">
      {children}
      {link ? (
        <div role="status" className="rounded-md bg-green-50 p-3">
          <p className="mb-2 text-sm text-green-800">{sent.message}</p>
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
    </ActionForm>
  );
}
