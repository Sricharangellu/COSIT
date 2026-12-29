import Link from "next/link";
import { Logo } from "@/components/logo";
import { SupportLink } from "@/components/support-link";
import { buttonClass } from "@/components/ui";

const features = [
  {
    title: "Vendor-first CRM",
    body: "Keep every staffing vendor, end client and direct employer in one place, with the recruiters who work there.",
  },
  {
    title: "One job, many vendors",
    body: "Track the same role across Vendor A and Vendor B. COSIT warns you before you get submitted twice to the same client.",
  },
  {
    title: "Rates, RTRs and contract terms",
    body: "Record the rate, right-to-represent status, duration and work mode for every submission.",
  },
  {
    title: "Pipeline from submission to offer",
    body: "See every submission move from prospect to screening, interviews, offer and accepted.",
  },
  {
    title: "Follow-ups that don't slip",
    body: "Tasks with due dates, plus a list of recruiters you haven't spoken to in two weeks.",
  },
  {
    title: "Notes, calls and email links",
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
    items: ["Everything in Free", "Outlook sync", "Calendar integration", "Analytics"],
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

export default function Home() {
  return (
    <div className="bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo />
        <nav className="flex items-center gap-3">
          <Link href="/login" className="text-sm font-medium text-slate-700 hover:text-slate-900">
            Log in
          </Link>
          <Link href="/signup" className={buttonClass.primary}>
            Get started
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-4xl px-6 pt-16 pb-20 text-center">
          <p className="mb-4 inline-block rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
            For IT consultants working with staffing vendors
          </p>
          <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-6xl">
            Your career. Your contacts. Your opportunities. One system.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-600">
            COSIT is a personal CRM for your job search. Track vendors, recruiters, end clients, submissions,
            interviews and offers without losing track of who submitted you where.
          </p>
          <div className="mt-10 flex justify-center gap-3">
            <Link href="/signup" className={`${buttonClass.primary} px-5 py-3 text-base`}>
              Create your free account
            </Link>
            <a href="#how" className={`${buttonClass.secondary} px-5 py-3 text-base`}>
              See how it works
            </a>
          </div>
        </section>

        <section id="how" className="bg-slate-50 py-20">
          <div className="mx-auto max-w-5xl px-6">
            <h2 className="text-center text-2xl font-semibold text-slate-900">
              Built for how contract hiring actually works
            </h2>
            <div className="mx-auto mt-10 max-w-3xl rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
              <p className="text-sm font-medium text-slate-500">Example</p>
              <p className="mt-1 text-lg font-semibold">Power BI Developer · ABC Financial Services</p>
              <p className="text-sm text-slate-600">Dallas, TX · Contract · $65/hr</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 p-4">
                  <p className="font-medium">Vendor A · John</p>
                  <p className="mt-1 text-sm text-green-700">Submitted · RTR signed</p>
                </div>
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
                  <p className="font-medium">Vendor B · David</p>
                  <p className="mt-1 text-sm text-amber-800">Hold on: you were already submitted to this client by Vendor A</p>
                </div>
              </div>
            </div>
            <div className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((f) => (
                <div key={f.title}>
                  <h3 className="font-semibold text-slate-900">{f.title}</h3>
                  <p className="mt-2 text-sm text-slate-600">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="py-20">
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
            <SupportLink>Support</SupportLink>
          </nav>
        </div>
      </footer>
    </div>
  );
}
