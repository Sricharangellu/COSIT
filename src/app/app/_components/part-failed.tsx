"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { buttonClass } from "@/components/ui";

/** In place of a part of a page that could not be read. The rest of the page still works. `what` as in "the timeline". */
export function PartFailed({ what, reference }: { what: string; reference: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div role="alert" className="space-y-3 text-sm text-slate-700">
      <p>We couldn&apos;t load {what}. Nothing was lost.</p>
      <button type="button" disabled={pending} onClick={() => start(() => router.refresh())} className={buttonClass.secondary}>
        {pending ? "Loading…" : "Try again"}
      </button>
      <p className="text-xs text-slate-500">Reference for support: {reference}</p>
    </div>
  );
}
