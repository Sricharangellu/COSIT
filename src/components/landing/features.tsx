// `icon` is the path data of a 24x24 outline icon.
const features = [
  {
    title: "Vendor-first CRM",
    body: "Keep every staffing vendor, end client and direct employer in one place, with the recruiters who work there.",
    icon: "M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14 10h5a1 1 0 0 1 1 1v10M2 21h20M8 8h2M8 12h2M8 16h2",
  },
  {
    title: "One job, many vendors",
    body: "Track the same role across Vendor A and Vendor B. COSIT warns you before you get submitted twice to the same client.",
    icon: "M6 3v12M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM18 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM18 9a9 9 0 0 1-9 9",
  },
  {
    title: "Rates, RTRs and contract terms",
    body: "Record the rate, right-to-represent status, duration and work mode for every submission.",
    icon: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5ZM14 3v5h5M9 13h6M9 17h4",
  },
  {
    title: "Pipeline from submission to offer",
    body: "See every submission move from prospect to screening, interviews, offer and accepted.",
    icon: "M4 4h4v16H4zM10 4h4v11h-4zM16 4h4v7h-4z",
  },
  {
    title: "Follow-ups that don't slip",
    body: "Tasks with due dates, plus a list of recruiters you haven't spoken to in two weeks.",
    icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2",
  },
  {
    title: "Notes, calls and email links",
    body: "Log every call and conversation against the recruiter, vendor and job it belongs to.",
    icon: "M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM8 9h8M8 13h5",
  },
];

export function Features() {
  return (
    <section id="features" className="scroll-mt-16 bg-slate-50 py-20">
      <div className="mx-auto max-w-6xl px-6">
        <h2 className="text-center text-3xl font-semibold tracking-tight text-slate-900">
          Everything your job search needs
        </h2>
        <ul className="mt-12 grid gap-6 lg:grid-cols-3">
          {features.map((f) => (
            <li key={f.title} className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
              <span className="grid h-10 w-10 place-items-center rounded-lg bg-indigo-50 text-indigo-600">
                <svg
                  aria-hidden
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={f.icon} />
                </svg>
              </span>
              <h3 className="mt-4 font-semibold text-slate-900">{f.title}</h3>
              <p className="mt-2 text-sm text-slate-600">{f.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
