import { Badge, formatDate } from "@/components/ui";
import { CLOSED_STATUSES, SENT_TO_CLIENT } from "@/lib/domain";
import type { Submission } from "@/lib/types";

/** How many days ahead a right to represent that ends is mentioned. */
const RTR_DAYS = 7;

export type Alert = { tone: "red" | "amber"; text: string };

/**
 * What needs attention on a submission, for its page and for a card. `today` as YYYY-MM-DD in the person's time zone. `sentThrough`: the
 * vendors that sent this job, with null for a direct application.
 */
export function alertsOf(
  s: Pick<Submission, "status" | "rtr" | "rtr_expires_on" | "follow_up_on" | "vendor_id">,
  today: string,
  sentThrough: ReadonlySet<string | null> = new Set(),
): Alert[] {
  if (s.status === "accepted" || CLOSED_STATUSES.includes(s.status)) return [];
  const alerts: Alert[] = [];
  const day = (value: string) => formatDate(value, false, "UTC");
  if (s.follow_up_on && s.follow_up_on < today) alerts.push({ tone: "red", text: `Follow-up overdue since ${day(s.follow_up_on)}` });
  else if (s.follow_up_on === today) alerts.push({ tone: "amber", text: "Follow up today" });
  if (s.rtr === "signed" && s.rtr_expires_on) {
    const left = (Date.parse(s.rtr_expires_on) - Date.parse(today)) / 86_400_000;
    if (left < 0) alerts.push({ tone: "red", text: `RTR expired ${day(s.rtr_expires_on)}` });
    else if (left <= RTR_DAYS) alerts.push({ tone: "amber", text: left ? `RTR expires in ${left} ${left === 1 ? "day" : "days"}` : "RTR expires today" });
  }
  if (!SENT_TO_CLIENT.has(s.status)) return alerts;
  if (s.vendor_id && s.rtr !== "signed") alerts.push({ tone: "amber", text: "Sent without signed RTR" });
  if (sentThrough.size > 1) {
    const vendors = sentThrough.size - (sentThrough.has(null) ? 1 : 0);
    alerts.push({ tone: "amber", text: `Sent by ${vendors} ${vendors === 1 ? "vendor" : "vendors"}${sentThrough.has(null) ? " and directly" : ""}` });
  }
  return alerts;
}

export function Alerts({ alerts }: { alerts: Alert[] }) {
  return alerts.length ? (
    <ul aria-label="Needs attention" className="flex flex-wrap gap-2">
      {alerts.map((a) => (
        <li key={a.text}>
          <Badge tone={a.tone}>{a.text}</Badge>
        </li>
      ))}
    </ul>
  ) : null;
}
