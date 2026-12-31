import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, formatDate } from "@/components/ui";
import { formatRate } from "@/lib/domain";
import type { SubmissionRow } from "@/lib/list-defs";
import { submissionHref } from "@/lib/submission-rules";
import { Alerts, type Alert } from "./alerts";
import { Mark } from "./status";

export type BoardCard = SubmissionRow & { alerts: Alert[] };
const MOST_ALERTS = 2;

/** What a card on the board says. `from`: the address of the board, for the way back. `children`: the menu that moves it. */
export function CardContent({ card: c, from, timeZone, children }: { card: BoardCard; from: string; timeZone: string; children: ReactNode }) {
  const more = c.alerts.length - MOST_ALERTS;
  const line = (...parts: (string | null | false)[]) => parts.filter(Boolean).join(" · ");
  const facts = line(c.rate !== null && formatRate(c.rate, c.rate_unit), c.submitted_at !== null && `Submitted ${formatDate(c.submitted_at, false, timeZone)}`);
  return (
    <div className="space-y-1 text-xs text-slate-600">
      {/* Not draggable by itself: that would drag its address instead of the card. */}
      <Link href={submissionHref(c, from)} prefetch={false} draggable={false} className="line-clamp-2 text-sm font-medium wrap-anywhere text-slate-900 hover:text-indigo-700">
        {c.job_title}
      </Link>
      <p className="line-clamp-2 wrap-anywhere">{c.company_name ?? "Client not disclosed"}</p>
      <p className="line-clamp-2 wrap-anywhere">{line(c.vendor_id ? `via ${c.vendor_name ?? "a vendor"}` : "Direct application", c.recruiter_name)}</p>
      {facts ? <p>{facts}</p> : null}
      {c.next_step ? <p className="line-clamp-2 wrap-anywhere text-slate-800">Next: {c.next_step}</p> : null}
      {c.follow_up_on ? <p>Follow up {formatDate(c.follow_up_on, false, "UTC")}</p> : null}
      <div className="flex flex-wrap gap-1 empty:hidden">
        {c.status === "screening" ? <Badge tone="indigo">Screening</Badge> : null}
        <Mark row={c} />
      </div>
      <Alerts alerts={c.alerts.slice(0, MOST_ALERTS)} />
      {more > 0 ? <p>+{more} more</p> : null}
      <div className="pt-1">{children}</div>
    </div>
  );
}
