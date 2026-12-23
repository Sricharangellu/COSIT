import Link from "next/link";
import { buttonClass, cn } from "@/components/ui";

// Plan names match the `plan` check constraint on public.profiles.
const plans = [
  {
    name: "Free",
    price: "$0",
    note: "while in beta",
    items: ["Vendor and contact CRM", "Job and submission pipeline", "Tasks and reminders", "Notes and call logs"],
    available: true,
  },
  {
    name: "Pro",
    price: "$9.99",
    note: "per month",
    items: ["Everything in Free", "Gmail and Outlook sync", "Calendar integration", "Analytics"],
    available: false,
  },
  {
    name: "Premium",
    price: "$19.99",
    note: "per month",
    items: ["Everything in Pro", "AI email summaries", "Smart follow-up suggestions", "Opportunity matching"],
    available: false,
  },
];

export function Pricing() {
  return (
    <section id="pricing" className="scroll-mt-16 py-20">
      <div className="mx-auto max-w-6xl px-6">
        <h2 className="text-center text-3xl font-semibold tracking-tight text-slate-900">Simple pricing</h2>
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {plans.map((p) => (
            <div
              key={p.name}
              className={cn(
                "flex flex-col rounded-xl p-6",
                p.available ? "shadow-md ring-2 ring-indigo-600" : "ring-1 ring-slate-200",
              )}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">{p.name}</h3>
                {p.available ? (
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                    Recommended
                  </span>
                ) : null}
              </div>
              <p className="mt-3">
                <span className="text-3xl font-bold">{p.price}</span>{" "}
                <span className="text-sm text-slate-500">{p.note}</span>
              </p>
              <ul className="mt-5 mb-6 space-y-2 text-sm text-slate-700">
                {p.items.map((i) => (
                  <li key={i}>
                    <span aria-hidden>✓</span> {i}
                  </li>
                ))}
              </ul>
              {p.available ? (
                <Link href="/signup" className={cn(buttonClass.primary, "mt-auto w-full")}>
                  Start free
                </Link>
              ) : (
                <button type="button" disabled className={cn(buttonClass.secondary, "mt-auto w-full")}>
                  Coming soon
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
