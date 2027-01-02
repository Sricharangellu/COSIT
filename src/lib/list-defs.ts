import { toCsv } from "@/lib/csv";
import {
  ACTIVITY_KIND_LABEL, ACTIVITY_KINDS, COMPANY_KIND_LABEL, COMPANY_KINDS, EMPLOYMENT_TYPE_LABEL, EMPLOYMENT_TYPES, formatRate, JOB_STATUS_LABEL, JOB_STATUSES,
  RTR_LABEL, RTR_STATUSES, WORK_MODE_LABEL, WORK_MODES,
} from "@/lib/domain";
import { visibleColumns, type Column, type Field, type ListDef, type ListPage, type ListState } from "@/lib/filters";
import { JOB_STAGE_LABEL, JOB_STAGES } from "@/lib/job-search";
import { STAGE_LABEL, STAGES, type Stage } from "@/lib/stages";
import { dayKey } from "@/lib/timezone";
import type { CompanyListRow, ContactListRow, JobListRow, SubmissionListRow } from "@/lib/types";
import { RECRUITER_TITLES, RELATIONSHIP_LABEL, RELATIONSHIPS } from "@/lib/vendors";

// What can be filtered, sorted, shown and exported on each list. No I/O here. A column that is not here never reaches a query.
/** Nothing is left to do for these. */
export const OVER: Stage[] = ["hired", "rejected", "withdrawn"];

type JobPart = Pick<JobListRow, "reference_id" | "source_url" | "location" | "work_mode" | "employment_type" | "source" | "platform" | "end_client_id" | "company_name">;

const optionsOf = <T extends string>(values: readonly T[], labels: Record<T, string>) => values.map((value) => ({ value, label: labels[value] }));
const SIZE: [string, string] = ["lowest first", "highest first"];
const STEPS: [string, string] = ["first step first", "last step first"];
const day = (at: string | null, timeZone: string) => (at ? dayKey(new Date(at), timeZone) : null);
const labelOf = <T extends string>(labels: Record<T, string>, value: T | null) => (value === null ? null : labels[value]);

/** The same on submissions and jobs. */
const JOB_DETAILS: Field<JobPart>[] = [
  { key: "company", label: "Company", group: "Job", type: "text", column: "company_name" },
  { key: "reference", label: "Reference ID", group: "Job", type: "text", column: "reference_id" },
  { key: "link", label: "Link", group: "Job", type: "text", column: "source_url" },
  { key: "location", label: "Location", group: "Job details", type: "text", column: "location" },
  { key: "work_mode", label: "Work arrangement", group: "Job details", type: "choice", column: "work_mode", options: optionsOf(WORK_MODES, WORK_MODE_LABEL), none: "Not stated" },
  { key: "type", label: "Employment type", group: "Job details", type: "choice", column: "employment_type", options: optionsOf(EMPLOYMENT_TYPES, EMPLOYMENT_TYPE_LABEL), none: "Not stated" },
];
const JOB_SOURCE: Field<JobPart>[] = [
  { key: "source", label: "Where you found it", group: "Source", type: "choice", column: "source", none: "Not stated" },
  { key: "platform", label: "Posting platform", group: "Source", type: "text", column: "platform" },
];
const JOB_COLUMNS: Column<JobPart>[] = [
  { key: "location", label: "Location", sort: ["location"], text: (r) => r.location },
  { key: "work_mode", label: "Work arrangement", sort: ["work_mode"], text: (r) => labelOf(WORK_MODE_LABEL, r.work_mode) },
  { key: "type", label: "Employment type", sort: ["employment_type"], text: (r) => labelOf(EMPLOYMENT_TYPE_LABEL, r.employment_type) },
  { key: "reference", label: "Reference ID", sort: ["reference_id"], text: (r) => r.reference_id },
  { key: "source", label: "Source", sort: ["source"], text: (r) => r.source },
];

export const SUBMISSION_LIST: ListDef<SubmissionListRow> = {
  page: "submissions",
  noun: ["submission", "submissions"],
  source: "submission_list",
  fields: [
    { key: "title", label: "Title", group: "Job", type: "text", column: "job_title" },
    ...JOB_DETAILS,
    { key: "vendor", label: "Vendor", group: "Vendor", type: "choice", column: "vendor_id", from: "companies", none: "Direct application" },
    { key: "relationship", label: "Relationship", group: "Vendor", type: "choice", column: "vendor_relationship", options: optionsOf(RELATIONSHIPS, RELATIONSHIP_LABEL), none: "Not set" },
    { key: "recruiter", label: "Recruiter", group: "Recruiter", type: "choice", column: "recruiter_id", from: "contacts", none: "No recruiter" },
    { key: "recruiter_name", label: "Recruiter name", group: "Recruiter", type: "text", column: "recruiter_name" },
    { key: "recruiter_email", label: "Recruiter email", group: "Recruiter", type: "text", column: "recruiter_email" },
    { key: "recruiter_phone", label: "Recruiter phone", group: "Recruiter", type: "text", column: "recruiter_phone", phone: true },
    {
      key: "stage", label: "Status", group: "Submission", type: "choice", column: "pipeline_stage",
      // "Submitted" holds both. The last one finds only those in screening.
      options: [...optionsOf(STAGES, STAGE_LABEL), { value: "screening", label: "Submitted: screening", column: "status" }],
    },
    { key: "rate", label: "Rate", group: "Submission", type: "number", column: "rate", unit: "rate_unit" },
    { key: "rate_unit", label: "Rate type", group: "Submission", type: "choice", column: "rate_unit", options: [{ value: "hourly", label: "Per hour" }, { value: "annual", label: "Per year" }] },
    // The reason stays when the first submission is deleted; the link to it does not.
    { key: "exception", label: "Exception", group: "Submission", type: "flag", column: "duplicate_reason", flag: "filled" },
    { key: "rtr", label: "RTR status", group: "RTR", type: "choice", column: "rtr", options: optionsOf(RTR_STATUSES, RTR_LABEL) },
    { key: "rtr_expires", label: "RTR expires", group: "RTR", type: "date", column: "rtr_expires_on", ahead: true, late: { word: "Expired", column: "pipeline_stage", over: OVER } },
    { key: "added", label: "Added", group: "Dates", type: "time", column: "created_at" },
    { key: "submitted", label: "Submitted", group: "Dates", type: "time", column: "submitted_at" },
    { key: "follow_up", label: "Follow-up", group: "Dates", type: "date", column: "follow_up_on", ahead: true, late: { word: "Overdue", column: "pipeline_stage", over: OVER } },
    { key: "last_activity", label: "Last activity", group: "Activity", type: "time", column: "last_activity_at" },
    { key: "activity", label: "Kind of activity", group: "Activity", type: "choice", column: "activity_kinds", array: true, options: optionsOf(ACTIVITY_KINDS, ACTIVITY_KIND_LABEL), none: "None" },
    ...JOB_SOURCE,
  ],
  columns: [
    { key: "title", label: "Job title", shown: true, fixed: true, sort: ["job_title"], text: (r) => r.job_title },
    { key: "company", label: "Company", shown: true, sort: ["company_name"], text: (r) => r.company_name },
    { key: "vendor", label: "Vendor", shown: true, sort: ["vendor_name"], text: (r) => (r.vendor_id ? r.vendor_name : "Direct application") },
    { key: "recruiter", label: "Recruiter", shown: true, sort: ["recruiter_name"], text: (r) => r.recruiter_name },
    { key: "rate", label: "Rate", shown: true, sort: ["rate"], ends: SIZE, text: (r) => (r.rate === null ? null : formatRate(r.rate, r.rate_unit)) },
    // The first two are lists with an order in the database, which is close to that of the board. The name of the stage only parts new ones from those
    // with a first contact.
    { key: "stage", label: "Status", shown: true, sort: ["status", "rtr", "pipeline_stage"], ends: STEPS, text: (r) => (r.status === "screening" ? "Submitted: screening" : STAGE_LABEL[r.pipeline_stage]) },
    { key: "rtr", label: "RTR", shown: true, sort: ["rtr", "rtr_expires_on"], ends: STEPS, text: (r) => (r.rtr_expires_on ? `${RTR_LABEL[r.rtr]}, until ${r.rtr_expires_on}` : RTR_LABEL[r.rtr]) },
    { key: "submitted", label: "Submitted", shown: true, sort: ["submitted_at"], newest: true, text: (r, zone) => day(r.submitted_at, zone) },
    { key: "follow_up", label: "Follow-up", shown: true, sort: ["follow_up_on"], newest: true, text: (r) => r.follow_up_on },
    { key: "last_activity", label: "Last activity", shown: true, sort: ["last_activity_at"], newest: true, text: (r, zone) => day(r.last_activity_at, zone) },
    ...JOB_COLUMNS,
    { key: "next_step", label: "Next step", sort: ["next_step"], text: (r) => r.next_step },
    { key: "added", label: "Added", sort: ["created_at"], newest: true, text: (r, zone) => day(r.created_at, zone) },
    { key: "number", label: "Submission number", exportOnly: true, text: (r) => (r.submission_number === null ? null : String(r.submission_number)) },
    { key: "exception", label: "Exception", exportOnly: true, text: (r) => (r.duplicate_reason ? "Yes" : "No") },
    { key: "exception_reason", label: "Exception reason", exportOnly: true, text: (r) => r.duplicate_reason },
  ],
  defaultSort: "-last_activity",
  textColumns: ["job_title", "vendor_name", "company_name", "recruiter_name", "next_step", "notes"], // as in search_all()
};

export const JOB_LIST: ListDef<JobListRow> = {
  page: "jobs",
  noun: ["job", "jobs"],
  source: "job_list",
  fields: [
    { key: "title", label: "Title", group: "Job", type: "text", column: "title" },
    ...JOB_DETAILS,
    { key: "status", label: "Job status", group: "Job details", type: "choice", column: "status", options: optionsOf(JOB_STATUSES, JOB_STATUS_LABEL) },
    { key: "stage", label: "Stage", group: "Job details", type: "choice", column: "stage", options: optionsOf(JOB_STAGES, JOB_STAGE_LABEL), until: "sent_count" },
    { key: "has_submissions", label: "Has submissions", group: "Submissions", type: "flag", column: "submission_count", flag: "positive" },
    { key: "added", label: "Added", group: "Dates", type: "time", column: "created_at" },
    { key: "posted", label: "Posted", group: "Dates", type: "date", column: "posted_on" },
    ...JOB_SOURCE,
  ],
  columns: [
    { key: "title", label: "Job title", shown: true, fixed: true, sort: ["title"], text: (r) => r.title },
    { key: "company", label: "Company", shown: true, sort: ["company_name"], text: (r) => r.company_name },
    { key: "status", label: "Job status", shown: true, sort: ["status"], ends: STEPS, text: (r) => JOB_STATUS_LABEL[r.status] },
    { key: "stage", label: "Stage", sort: ["stage"], text: (r) => JOB_STAGE_LABEL[r.stage] },
    { key: "submissions", label: "Submissions", shown: true, sort: ["submission_count"], ends: SIZE, text: (r) => String(r.submission_count) },
    { key: "sent", label: "Sent", sort: ["sent_count"], ends: SIZE, text: (r) => String(r.sent_count) },
    ...JOB_COLUMNS,
    { key: "posted", label: "Posted", sort: ["posted_on"], newest: true, text: (r) => r.posted_on },
    { key: "added", label: "Added", shown: true, sort: ["created_at"], newest: true, text: (r, zone) => day(r.created_at, zone) },
  ],
  defaultSort: "-added",
  textColumns: ["title", "company_name", "reference_id", "source_url", "location", "description"], // as in search_all()
};
/** With COSIT_JOB_SEARCH: the page works out the match itself, from every job that fits. In the database it is by date. */
export const JOB_LIST_MATCHED: ListDef<JobListRow> = {
  ...JOB_LIST,
  columns: [{ key: "match", label: "Best match", sortOnly: true, sort: ["created_at"], newest: true, text: () => null }, ...JOB_LIST.columns],
  defaultSort: "-match",
};
/** Without it: jobs have no stage before applying. */
export const JOB_LIST_PLAIN: ListDef<JobListRow> = {
  ...JOB_LIST,
  fields: JOB_LIST.fields.filter((f) => f.key !== "stage"),
  columns: JOB_LIST.columns.filter((c) => c.key !== "stage"),
};

/** What was archived is left out until someone asks for it. */
const SHOW: Field<Pick<CompanyListRow, "archived_at">> = {
  key: "show", label: "Show", group: "Show", type: "choice", column: "archived_at", outside: true, absent: "used",
  options: [{ value: "used", label: "In use", when: "archived_at.is.null" }, { value: "archived", label: "Archived", when: "archived_at.not.is.null" }],
};

export const COMPANY_LIST: ListDef<CompanyListRow> = {
  page: "companies",
  noun: ["company", "companies"],
  source: "company_list",
  fields: [
    { key: "name", label: "Name", group: "Company", type: "text", column: "name" },
    { key: "kind", label: "Type", group: "Company", type: "choice", column: "kind", options: optionsOf(COMPANY_KINDS, COMPANY_KIND_LABEL) },
    { key: "relationship", label: "Relationship", group: "Company", type: "choice", column: "relationship", options: optionsOf(RELATIONSHIPS, RELATIONSHIP_LABEL), none: "Not set" },
    { key: "location", label: "Location", group: "Company", type: "text", column: "location" },
    SHOW,
    { key: "last_activity", label: "Last activity", group: "Dates", type: "time", column: "last_activity_at" },
    { key: "added", label: "Added", group: "Dates", type: "time", column: "created_at" },
  ],
  columns: [
    { key: "name", label: "Name", shown: true, fixed: true, sort: ["name"], text: (r) => r.name },
    { key: "kind", label: "Type", shown: true, sort: ["kind"], text: (r) => COMPANY_KIND_LABEL[r.kind] },
    { key: "relationship", label: "Relationship", shown: true, sort: ["relationship"], text: (r) => labelOf(RELATIONSHIP_LABEL, r.relationship) },
    { key: "recruiters", label: "Recruiters", shown: true, sort: ["recruiter_count"], ends: SIZE, text: (r) => String(r.recruiter_count) },
    { key: "submissions", label: "Submissions", shown: true, sort: ["submission_count"], ends: SIZE, text: (r) => String(r.submission_count) },
    { key: "open", label: "Open submissions", sort: ["open_submission_count"], ends: SIZE, text: (r) => String(r.open_submission_count) },
    { key: "last_activity", label: "Last activity", shown: true, sort: ["last_activity_at"], newest: true, text: (r, zone) => day(r.last_activity_at, zone) },
    { key: "location", label: "Location", sort: ["location"], text: (r) => r.location },
    { key: "website", label: "Website", text: (r) => r.website },
    { key: "email", label: "Email", sort: ["email"], text: (r) => r.email },
    { key: "phone", label: "Phone", text: (r) => r.phone },
    { key: "added", label: "Added", sort: ["created_at"], newest: true, text: (r, zone) => day(r.created_at, zone) },
  ],
  defaultSort: "name",
  textColumns: ["name", "website", "email", "location", "notes"], // as in search_all()
  phoneColumn: "phone",
};

export const CONTACT_LIST: ListDef<ContactListRow> = {
  page: "contacts",
  noun: ["contact", "contacts"],
  source: "contact_list",
  fields: [
    // A contact at a vendor, one who handles a submission, or one without a company whose title says so (isRecruiterTitle() in vendors.ts).
    { key: "who", label: "Kind of contact", group: "Contact", type: "choice", column: "company_kind", outside: true, options: [{ value: "recruiters", label: "Recruiters", when: `company_kind.eq.vendor,submission_count.gt.0,and(company_id.is.null,or(${RECRUITER_TITLES.map((t) => `title.ilike.*${t}*`).join()}))` }] },
    SHOW,
    { key: "name", label: "Name", group: "Contact", type: "text", column: "full_name" },
    { key: "email", label: "Email", group: "Contact", type: "text", column: "email" },
    { key: "phone", label: "Phone", group: "Contact", type: "text", column: "phone", phone: true },
    { key: "company", label: "Company", group: "Contact", type: "choice", column: "company_id", from: "companies", none: "No company" },
    { key: "last_contact", label: "Last contact", group: "Dates", type: "time", column: "last_contacted_at" },
    { key: "last_activity", label: "Last activity", group: "Dates", type: "time", column: "last_activity_at" },
    { key: "added", label: "Added", group: "Dates", type: "time", column: "created_at" },
  ],
  columns: [
    { key: "name", label: "Name", shown: true, fixed: true, sort: ["full_name"], text: (r) => r.full_name },
    { key: "company", label: "Company", shown: true, sort: ["company_name"], text: (r) => r.company_name },
    { key: "title", label: "Job title", shown: true, sort: ["title"], text: (r) => r.title },
    { key: "email", label: "Email", shown: true, sort: ["email"], text: (r) => r.email },
    { key: "phone", label: "Phone", shown: true, text: (r) => r.phone },
    { key: "submissions", label: "Submissions", sort: ["submission_count"], ends: SIZE, text: (r) => String(r.submission_count) },
    { key: "last_contact", label: "Last contact", shown: true, sort: ["last_contacted_at"], newest: true, text: (r, zone) => day(r.last_contacted_at, zone) },
    { key: "last_activity", label: "Last activity", sort: ["last_activity_at"], newest: true, text: (r, zone) => day(r.last_activity_at, zone) },
    { key: "added", label: "Added", sort: ["created_at"], newest: true, text: (r, zone) => day(r.created_at, zone) },
  ],
  defaultSort: "name",
  textColumns: ["full_name", "email", "title", "company_name", "linkedin_url", "notes"], // as in search_all()
  phoneColumn: "phone",
};

// With the calendar filter of the page, that date sorts the list until the person chooses another order. The page adds the dates themselves.
const CONTACT_LIST_ADDED: ListDef<ContactListRow> = { ...CONTACT_LIST, defaultSort: "-added" };
const CONTACT_LIST_CONTACTED: ListDef<ContactListRow> = { ...CONTACT_LIST, defaultSort: "-last_contact" };
const CONTACT_LIST_WAITING: ListDef<ContactListRow> = {
  ...CONTACT_LIST,
  columns: [{ key: "waiting", label: "Waiting longest", sortOnly: true, sort: ["last_contacted_at", "full_name"], emptyFirst: true, text: () => null }, ...CONTACT_LIST.columns],
  defaultSort: "waiting",
};

/** What the pages and files read, instead of everything: notes and descriptions are long. */
export const SUBMISSION_READ = [
  "id", "job_id", "job_title", "company_name", "vendor_id", "vendor_name", "recruiter_name", "rate", "rate_unit", "status", "pipeline_stage", "rtr", "rtr_expires_on", "submitted_at",
  "follow_up_on", "last_activity_at", "location", "work_mode", "employment_type", "reference_id", "source", "next_step", "created_at", "duplicate_reason", "submission_number",
] as const satisfies readonly (keyof SubmissionListRow)[];
export type SubmissionRow = Pick<SubmissionListRow, (typeof SUBMISSION_READ)[number]>;
export const JOB_READ = [
  "id", "title", "company_name", "status", "stage", "submission_count", "sent_count", "location", "work_mode", "employment_type", "reference_id", "source", "posted_on", "created_at",
] as const satisfies readonly (keyof JobListRow)[];
export type JobRow = Pick<JobListRow, (typeof JOB_READ)[number]>;
export const COMPANY_READ = ["id", "name", "kind", "location", "relationship", "archived_at", "recruiter_count", "submission_count", "last_activity_at"] as const satisfies readonly (keyof CompanyListRow)[];
export type CompanyRow = Pick<CompanyListRow, (typeof COMPANY_READ)[number]>;
export const CONTACT_READ = ["id", "full_name", "title", "email", "phone", "company_id", "company_name", "last_contacted_at", "archived_at"] as const satisfies readonly (keyof ContactListRow)[];
export type ContactRow = Pick<ContactListRow, (typeof CONTACT_READ)[number]>;

/** By name, because a definition holds functions and so cannot go from the server to the browser. */
export type ListName = ListPage | "jobs_matched" | "contacts_added" | "contacts_contacted" | "contacts_waiting";
export const LISTS: Record<ListName, ListDef> = {
  submissions: SUBMISSION_LIST, jobs: JOB_LIST_PLAIN, jobs_matched: JOB_LIST_MATCHED, companies: COMPANY_LIST, contacts: CONTACT_LIST,
  contacts_added: CONTACT_LIST_ADDED, contacts_contacted: CONTACT_LIST_CONTACTED, contacts_waiting: CONTACT_LIST_WAITING,
};
/** All a saved view of the page may use. */
export const VIEW_LISTS: Record<ListPage, ListDef> = { submissions: SUBMISSION_LIST, jobs: JOB_LIST_MATCHED, companies: COMPANY_LIST, contacts: CONTACT_LIST };

/** The visible columns and those that belong only into a file. Days are those of the person. Starts with a UTF-8 mark, for Excel. */
export function listCsv<Row>(def: ListDef<Row>, state: Pick<ListState, "columns">, rows: Row[], timeZone: string): string {
  const columns = [...visibleColumns(def, state), ...def.columns.filter((c) => c.exportOnly)];
  return `\uFEFF${toCsv([columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => c.text(r, timeZone)))])}`;
}
