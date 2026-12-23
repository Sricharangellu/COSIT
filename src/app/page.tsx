import Link from "next/link";
import { Logo } from "@/components/logo";
import { buttonClass } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";

const features = [
  {
    title: "Vendor-first CRM",
    icon: "M4 21V5l8-2v18M12 9h8v12M8 8v.01M8 12v.01M8 16v.01M16 13v.01M16 17v.01",
    body: "Keep every staffing vendor, end client and direct employer in one place, with the recruiters who work there.",
  },
  {
    title: "One job, many vendors",
    icon: "M6 4v16M6 12h6a6 6 0 0 0 6-6M18 6l-3 2M18 6l3 2",
    body: "Track the same role across Vendor A and Vendor B. COSIT warns you before you get submitted twice to the same client.",
  },
  {
    title: "Rates, RTRs and contract terms",
    icon: "M12 3v18M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H8",
    body: "Record the rate, right-to-represent status, duration and work mode for every submission.",
  },
  {
    title: "Pipeline from submission to offer",
    icon: "M5 4v12M12 4v16M19 4v8",
    body: "See every submission move from prospect to screening, interviews, offer and accepted.",
  },
  {
    title: "Follow-ups that don't slip",
    icon: "M4 6h16v14H4zM8 3v6M16 3v6M9 15l2 2 4-4",
    body: "Tasks with due dates, plus a list of recruiters you haven't spoken to in two weeks.",
  },
  {
    title: "Notes, calls and email links",
    icon: "M5 3h14v18H5zM8 8h8M8 12h8M8 16h5",
    body: "Log every call and conversation against the recruiter, vendor and job it belongs to.",
  },
];

const plans = [
  {
    name: "Free",
    price: "$0",
    note: "while in beta",
    items: ["Vendor and contact CRM", "Job and submission pipeline", "Tasks and reminders", "Notes and call logs"],
    cta: "Start free",
    highlight: true,
  },
  {
    name: "Pro",
    price: "$9.99",
    note: "per month, coming soon",
    items: ["Everything in Free", "Gmail and Outlook sync", "Calendar integration", "Analytics"],
    cta: null,
    highlight: false,
  },
  {
    name: "Premium",
    price: "$19.99",
    note: "per month, coming soon",
    items: ["Everything in Pro", "AI email summaries", "Smart follow-up suggestions", "Opportunity matching"],
    cta: null,
    highlight: false,
  },
];

export default async function Home() {
  // Deployments without Supabase settings (e.g. previews) still show the public page.
  const claims = process.env.NEXT_PUBLIC_SUPABASE_URL
    ? (await (await createClient()).auth.getClaims()).data?.claims
    : undefined;
  const email = typeof claims?.email === "string" ? claims.email : null;

  return (
    <div className="bg-white">
      <header className="sticky top-0 z-10 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Logo />
          <nav aria-label="Page sections" className="hidden gap-6 text-sm text-slate-600 sm:flex">
            <a href="#how" className="hover:text-slate-900">
              Features
            </a>
            <a href="#pricing" className="hover:text-slate-900">
              Pricing
            </a>
          </nav>
          {email ? (
            <details className="relative">
              <summary
                aria-label="Account menu"
                className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-full bg-indigo-600 text-sm font-semibold text-white uppercase"
              >
                {email[0]}
              </summary>
              <div className="absolute right-0 mt-2 w-56 rounded-lg bg-white p-2 text-sm shadow-lg ring-1 ring-slate-200">
                <p className="truncate px-2 py-1 text-slate-500">{email}</p>
                <Link href="/app" className="block rounded px-2 py-1 hover:bg-slate-50">
                  Open workspace
                </Link>
                <form action="/auth/signout" method="post">
                  <button className="w-full rounded px-2 py-1 text-left hover:bg-slate-50">Log out</button>
                </form>
              </div>
            </details>
          ) : (
            <div className="flex items-center gap-3">
              <Link href="/login" className="text-sm font-medium text-slate-700 hover:text-slate-900">
                Log in
              </Link>
              <Link href="/signup" className={buttonClass.primary}>
                Get started
              </Link>
            </div>
          )}
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 lg:grid-cols-2">
          <div>
            <p className="mb-4 inline-block rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
              For IT consultants working with staffing vendors
            </p>
            <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
              Your career. Your contacts. Your opportunities. One system.
            </h1>
            <p className="mt-6 text-lg text-slate-600">
              COSIT is a personal CRM for your job search. Track vendors, recruiters, end clients, submissions,
              interviews and offers without losing track of who submitted you where.
            </p>
            <div className="mt-10 flex flex-wrap gap-3">
              <Link href={email ? "/app" : "/signup"} className={`${buttonClass.primary} px-5 py-3 text-base`}>
                {email ? "Open your workspace" : "Create your free account"}
              </Link>
              <a href="#how" className={`${buttonClass.secondary} px-5 py-3 text-base`}>
                See how it works
              </a>
            </div>
          </div>
          <div className="rounded-xl bg-white p-6 shadow-lg ring-1 ring-slate-200">
            <p className="text-sm font-medium text-slate-500">Example</p>
            <p className="mt-1 text-lg font-semibold">Power BI Developer · ABC Financial Services</p>
            <p className="text-sm text-slate-600">Dallas, TX · Contract · $65/hr</p>
            <div className="mt-4 grid gap-3">
              <div className="rounded-lg border border-slate-200 p-4">
                <p className="font-medium">Vendor A · John</p>
                <p className="mt-1 text-sm text-green-700">Submitted · RTR signed</p>
              </div>
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
                <p className="font-medium">Vendor B · David</p>
                <p className="mt-1 text-sm text-amber-800">
                  Hold on: you were already submitted to this client by Vendor A
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="how" className="scroll-mt-20 bg-slate-50 py-20">
          <div className="mx-auto max-w-5xl px-6">
            <h2 className="text-center text-2xl font-semibold text-slate-900">
              Built for how contract hiring actually works
            </h2>
            <div className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((f) => (
                <div key={f.title} className="rounded-xl bg-white p-6 ring-1 ring-slate-200">
                  <svg
                    aria-hidden
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="mb-3 h-6 w-6 text-indigo-600"
                  >
                    <path d={f.icon} />
                  </svg>
                  <h3 className="font-semibold text-slate-900">{f.title}</h3>
                  <p className="mt-2 text-sm text-slate-600">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="scroll-mt-20 py-20">
          <div className="mx-auto max-w-5xl px-6">
            <h2 className="text-center text-2xl font-semibold text-slate-900">Simple pricing</h2>
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {plans.map((p) => (
                <div
                  key={p.name}
                  className={`rounded-xl p-6 ring-1 ${p.highlight ? "ring-2 ring-indigo-600" : "ring-slate-200"}`}
                >
                  <h3 className="font-semibold">{p.name}</h3>
                  <p className="mt-3">
                    <span className="text-3xl font-bold">{p.price}</span>{" "}
                    <span className="text-sm text-slate-500">{p.note}</span>
                  </p>
                  <ul className="mt-5 space-y-2 text-sm text-slate-700">
                    {p.items.map((i) => (
                      <li key={i}>✓ {i}</li>
                    ))}
                  </ul>
                  {p.cta ? (
                    <Link href="/signup" className={`${buttonClass.primary} mt-6 w-full`}>
                      {p.cta}
                    </Link>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 text-sm text-slate-500">
          <span>© {new Date().getFullYear()} COSIT</span>
          <nav className="flex gap-4">
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
