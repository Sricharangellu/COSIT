import { parseCsv } from "@/lib/csv";
import { MAX_SKILLS, understand } from "@/lib/job-score";
import { JOB_STAGES, type JobStage } from "@/lib/job-search";
import { importedJobSchema, type ImportedJob } from "@/lib/validation";

// Reads the jobs.csv of the discovery tool, or any CSV with a title and a company. No I/O.

export const MAX_IMPORT_JOBS = 300;
export const MAX_IMPORT_BYTES = 2_500_000;

const COLUMNS: Record<string, string> = {
  title: "title", job_title: "title", role: "title",
  company: "company_name", employer: "company_name", company_name: "company_name",
  location: "location", locations: "location",
  work_mode: "work_mode", employment_type: "employment_type", type: "employment_type",
  url: "urls", urls: "urls", link: "urls", links: "urls",
  source: "source", sources: "source",
  salary: "pay_note", pay: "pay_note",
  description: "description", stage: "stage", open: "open", min_years: "min_years",
  required_skills: "skills", skills: "skills", preferred_skills: "preferred_skills",
  posted_on: "posted_on", date_posted: "posted_on",
};

export type JobRow = { line: number; name: string; links: string[]; job: ImportedJob & { skills: string[]; preferred_skills: string[]; stage: JobStage; more_links: string[] } };
export type SkippedJob = { line: number; name: string; reason: string };

/** Undoes the quote mark that keeps spreadsheets from running a cell. "unknown" means empty. */
const clean = (v: string | undefined) => {
  const t = (v ?? "").replace(/^'(?=[=+\-@\t\r]|$)/, "").trim();
  return t.toLowerCase() === "unknown" ? "" : t;
};
const splitSkills = (v: string) => [...new Set(v.split(/[;,]/).map((s) => s.trim()).filter((s) => s && s.length <= 60))].slice(0, MAX_SKILLS);

function employmentType(v: string): string {
  const t = v.toLowerCase().replace(/[^a-z]/g, "");
  if (/contracttohire|contracttoperm|temptohire/.test(t)) return "contract_to_hire";
  if (/^full/.test(t) || t === "permanent") return "full_time";
  if (/^part/.test(t)) return "part_time";
  return /^contract/.test(t) ? "contract" : "";
}

/** A pay range in US dollars, only when the text leaves no doubt. Otherwise null, and the text is kept as written. */
export function parsePay(text: string): { min: number; max: number; unit: "hourly" | "annual" } | null {
  if (/[€£¥₹]|\b(CAD|AUD|NZD|SGD|HKD|EUR|GBP|INR|CHF)\b|\b[A-Z]{1,2}\$/i.test(text)) return null;
  if (!/\$|\bUSD\b/i.test(text)) return null;
  const n = "\\$?\\s?(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d+)?\\s?(k)?\\b";
  const ranges = [...text.matchAll(new RegExp(`${n}\\s*(?:-|–|—|to)\\s*${n}`, "gi"))];
  if (ranges.length !== 1) return null;
  const [, a, aDec = "", aK, b, bDec = "", bK] = ranges[0];
  const value = (whole: string, dec: string, k: string | undefined) => Number(whole.replace(/,/g, "") + dec) * (k ? 1000 : 1);
  const min = value(a, aDec, aK ?? bK);
  const max = value(b, bDec, bK);
  if (min > max) return null;
  const hourly = /\bhour|\/\s?hr\b|hourly/i.test(text);
  if (/\bmonth|\bweek|\bday\b|daily/i.test(text)) return null;
  if (hourly) return max < 1000 ? { min, max, unit: "hourly" } : null;
  return min >= 10_000 ? { min, max, unit: "annual" } : null;
}

/** As many places as fit, then how many more there are. */
function places(v: string): string {
  const all = [...new Set(v.split(";").map((p) => p.trim()).filter(Boolean))];
  if (all.join("; ").length <= 120) return all.join("; ");
  let kept = all.length;
  while (kept > 1 && all.slice(0, kept).join("; ").length > 105) kept -= 1;
  return `${all.slice(0, kept).join("; ").slice(0, 105)}${kept < all.length ? ` and ${all.length - kept} more` : ""}`;
}

/** Rows that cannot be used come back with the reason, never dropped silently. */
export function readJobsCsv(csv: string): { error: string } | { rows: JobRow[]; skipped: SkippedJob[]; ignored: string[] } {
  const [header, ...lines] = parseCsv(csv);
  if (!header) return { error: "The file is empty." };
  const fields = header.map((h) => COLUMNS[h.trim().toLowerCase().replace(/[ -]+/g, "_")]);
  if (!fields.includes("title") || !fields.includes("company_name")) return { error: 'The first row needs a "Title" and a "Company" column.' };
  const twice = fields.find((f, i) => f && fields.indexOf(f) !== i);
  if (twice) return { error: `Two columns hold the same detail: ${header.filter((_, i) => fields[i] === twice).join(" and ")}. Remove one.` };
  if (!lines.length) return { error: "The file has no jobs below the first row." };
  if (lines.length > MAX_IMPORT_JOBS) return { error: `This file has ${lines.length} jobs. Import up to ${MAX_IMPORT_JOBS} at a time.` };

  const rows: JobRow[] = [];
  const skipped: SkippedJob[] = [];
  lines.forEach((cells, i) => {
    const line = i + 2;
    const raw: Record<string, string> = {};
    fields.forEach((f, c) => {
      if (f) raw[f] = clean(cells[c]);
    });
    const name = [raw.title, raw.company_name].filter(Boolean).join(", ") || "No title";
    const links = (raw.urls ?? "").split(/\s+/).map((l) => l.replace(/;$/, "")).filter(Boolean);
    const pay = parsePay(raw.pay_note ?? "");
    const mode = (raw.work_mode ?? "").toLowerCase().replace(/[^a-z]/g, "");
    const parsed = importedJobSchema.safeParse({
      ...raw,
      location: places(raw.location ?? ""),
      work_mode: ["onsite", "hybrid", "remote"].includes(mode) ? mode : "",
      employment_type: employmentType(raw.employment_type ?? ""),
      status: /^(no|closed|false)$/i.test(raw.open ?? "") ? "closed" : "open",
      source_url: links[0] ?? "",
      more_links: links.slice(1, 21),
      pay_note: (raw.pay_note ?? "").slice(0, 300),
      salary_min: pay ? String(pay.min) : "",
      salary_max: pay ? String(pay.max) : "",
      salary_unit: pay?.unit ?? "annual",
    });
    if (!parsed.success) return void skipped.push({ line, name, reason: parsed.error.issues[0]?.message ?? "Not valid" });
    const found = raw.skills || raw.preferred_skills || !parsed.data.description ? null : understand(parsed.data.description);
    rows.push({
      line,
      name,
      links,
      job: {
        ...parsed.data,
        skills: found?.required ?? splitSkills(raw.skills ?? ""),
        preferred_skills: found?.preferred ?? splitSkills(raw.preferred_skills ?? ""),
        min_years: parsed.data.min_years ?? found?.years ?? null,
        stage: JOB_STAGES.find((s) => s === raw.stage?.toLowerCase()) ?? "discovered",
      },
    });
  });
  return { rows, skipped, ignored: header.filter((h, i) => h.trim() && !fields[i]) };
}
