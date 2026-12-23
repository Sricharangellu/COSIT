import Link from "next/link";
import { buttonClass } from "@/components/ui";

export function Hero() {
  return (
    <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 lg:grid-cols-2 lg:py-24">
      <div>
        <p className="mb-4 inline-block rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
          For IT consultants working with staffing vendors
        </p>
        <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          Your career. Your contacts. Your opportunities. One system.
        </h1>
        <p className="mt-6 text-lg text-slate-600">
          COSIT is a personal CRM for your job search. Track vendors, recruiters, end clients, submissions, interviews
          and offers without losing track of who submitted you where.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/signup" className={`${buttonClass.primary} px-5 py-3 text-base`}>
            Create your free account
          </Link>
          <a href="#how" className={`${buttonClass.secondary} px-5 py-3 text-base`}>
            See how it works
          </a>
        </div>
      </div>
      <SubmissionExample />
    </section>
  );
}

function SubmissionExample() {
  return (
    <div id="how" className="scroll-mt-24 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 sm:p-8">
      <h2 className="mb-4 text-sm font-semibold text-slate-900">Built for how contract hiring actually works</h2>
      <div className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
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
    </div>
  );
}
