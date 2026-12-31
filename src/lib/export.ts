import { toCsv } from "@/lib/csv";

// What the export of everything holds. No I/O here.

/** Every table with personal records. `select` adds readable names next to the ids. */
export const EXPORT_TABLES: { file: string; table: string; select?: string; about: string }[] = [
  { file: "companies", table: "companies", about: "Vendors, clients and employers" },
  { file: "contacts", table: "contacts", select: "*, company:companies(name)", about: "Recruiters and other people. company_id: companies" },
  { file: "gmail-suggestions", table: "gmail_suggestions", about: "What the checks of your Gmail found: people and programs, and how each detail was found" },
  { file: "jobs", table: "jobs", select: "*, end_client:companies(name)", about: "Jobs. end_client_id: companies" },
  { file: "applications", table: "submissions", select: "*, job:jobs(title), vendor:companies(name), recruiter:contacts(full_name)", about: "Submissions and direct applications. job_id: jobs, vendor_id: companies, recruiter_id: contacts, resume_version_id: resume-versions" },
  { file: "interviews", table: "interviews", about: "Interviews. submission_id: applications" },
  { file: "interview-questions", table: "interview_questions", about: "Questions and answers. interview_id: interviews" },
  { file: "tasks", table: "tasks", about: "Follow-ups" },
  { file: "activity", table: "activities", about: "Calls, emails, meetings and notes" },
  { file: "history", table: "job_events", about: "What changed on jobs and applications, and when: stage, status, rate, right to represent, vendor, recruiter, dates, resume, notes (not their text), exceptions with their reason, and deleted applications. actor_id: who did it. job_id: jobs, submission_id: applications" },
  { file: "scores", table: "job_scores", about: "The score of a job when you approved or skipped it. job_id: jobs" },
  { file: "skills-and-experience", table: "profile_facts", about: "What you entered about yourself" },
  { file: "preferences", table: "search_preferences", about: "What you look for, and your day" },
  { file: "resumes", table: "resumes", about: "Resumes. job_id: jobs" },
  { file: "resume-versions", table: "resume_versions", about: "Versions with their text. resume_id: resumes, exported_file: the file in resume-files" },
  { file: "saved-views", table: "saved_views", about: "Your saved views: the name, and the filters, sorting and columns as in the address of the page" },
];

/** These belong to a person, not to a workspace. */
export const BY_PERSON: ReadonlySet<string> = new Set(["gmail_suggestions", "saved_views"]);

export type Row = Record<string, unknown>;
/** Only say whose record it is, and in an export that is always the same person. */
const HIDDEN = new Set(["workspace_id", "user_id"]);

function cell(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value.join("\n");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** Starts with a UTF-8 mark, so that Excel shows accents correctly. A linked record becomes one column with its name. */
export function rowsToCsv(rows: Row[]): string {
  const keys = Object.keys(rows[0] ?? {}).filter((k) => !HIDDEN.has(k));
  const linked = new Set(keys.filter((k) => `${k}_id` in rows[0]!));
  const read = (row: Row, k: string) => (linked.has(k) ? cell(Object.values((row[k] as Row | null) ?? {})[0]) : cell(row[k]));
  return `\uFEFF${toCsv([keys.map((k) => (linked.has(k) ? `${k}_name` : k)), ...rows.map((r) => keys.map((k) => read(r, k)))])}`;
}

export function readme(day: string, counts: { file: string; about: string; count: number }[], files: number): string {
  return [
    `Your COSIT data, downloaded on ${day}`,
    "",
    "Files",
    ...counts.map((c) => (c.count ? `- ${c.file}.csv (${c.count}): ${c.about}` : `- ${c.file}: nothing recorded, so there is no file`)),
    `- resume-files (${files}): the resume files exactly as you uploaded them`,
    "",
    "How to read them",
    "- Open the .csv files with Excel, Numbers or Google Sheets.",
    "- Records point to each other with ids. The list above says which file a column points to.",
    "- A time ends with its difference from UTC: +00:00 is UTC itself.",
    "- A cell with several entries has one per line.",
    "- A text that starts with = + - or @ has a ' in front, so that a spreadsheet does not run it as a formula. Phone numbers do not.",
    "",
    "What is not in here",
    "- Your password and your Gmail connection.",
    "- Records of organizations you work with.",
    "",
    "This is a copy for you. COSIT cannot load it back in.",
    "It holds personal data about you and your contacts, so keep it in a safe place.",
    "",
  ].join("\r\n");
}
