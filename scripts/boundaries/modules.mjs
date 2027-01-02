// Which module owns which files and tables. Read by scripts/check-boundaries.mjs. Explained in docs/architecture/MODULES.md.
//
// files:  beginnings of paths below src/. The longest match wins, so `app/app/contacts/suggestions` can belong to another module than `app/app/contacts`.
// open:   the public interface: the files that other modules may import. Same kind of path. Everything else is private to the module.
// tables: tables and views that only this module reads and writes.
// joins:  modules whose tables it may read inside one of its own queries, as in select("title, client:companies(name)"). One query instead of many.

export const MODULES = {
  // Used by everyone. Owns no business table.
  shared: {
    files: [
      "components/", "instrumentation", "proxy.ts", "app/globals.css",
      "lib/content-security", "lib/csv", "lib/domain", "lib/env", "lib/log", "lib/next-path", "lib/query", "lib/record-error", "lib/request-timezone",
      "lib/seen", "lib/settings", "lib/supabase/", "lib/text-diff", "lib/timezone", "lib/types", "lib/validation", "lib/zip",
      "app/app/_components/choice-note", "app/app/_components/duplicate-question", "app/app/_components/edit-link", "app/app/_components/form-note",
      "app/app/_components/more-details", "app/app/_components/options", "app/app/_components/part-failed", "app/app/_components/seen-field",
      "app/app/_components/with-select", "app/app/_lib/test-support",
      "app/w/[id]/_crm/action-helpers", "app/w/[id]/_crm/context", "app/w/[id]/_crm/form", "app/w/[id]/_crm/parts",
    ],
    open: [""],
    tables: ["app_errors"],
    joins: [],
  },

  // Who someone is, and what they may do where.
  identity: {
    files: [
      "lib/auth", "lib/password-reset", "lib/recovery-link", "lib/workspace", "app/(auth)/", "app/auth/confirm/", "app/auth/signout/", "app/invite/", "app/onboarding/",
      "app/workspaces/", "app/workspace-actions", "app/app/account-actions", "app/app/profile-actions", "app/w/[id]/team/", "app/w/[id]/settings/", "app/w/[id]/switcher",
    ],
    open: ["lib/auth.ts", "lib/workspace.ts", "app/workspace-actions", "app/app/account-actions", "app/app/profile-actions", "app/w/[id]/switcher"],
    tables: [
      "profiles", "workspaces", "workspace_members", "roles", "permissions", "role_permissions", "invitations", "audit_logs", "auth_tries", "auth_limit_key",
    ],
    joins: [],
  },

  // Companies, contacts, tasks and the log of what happened.
  crm: {
    files: [
      "lib/crm", "lib/vendors", "app/app/companies/", "app/app/company-actions", "app/app/contacts/", "app/app/contact-actions", "app/app/tasks/", "app/app/task-actions",
      "app/app/_lib/company-ids", "app/app/_components/activity-log", "app/app/_components/archive-control", "app/app/_components/company-", "app/app/_components/contact-",
      "app/app/_components/recruiter-select", "app/app/_components/similar-records", "app/app/_components/task-list",
      "app/w/[id]/_crm/actions", "app/w/[id]/companies/", "app/w/[id]/contacts/", "app/w/[id]/tasks/",
    ],
    open: [
      "lib/crm", "lib/vendors", "app/app/company-actions", "app/app/contact-actions", "app/app/task-actions", "app/app/_lib/company-ids", "app/app/_components/activity-log",
      "app/app/_components/company-data", "app/app/_components/recruiter-select", "app/app/_components/task-list", "app/w/[id]/_crm/actions",
    ],
    tables: ["companies", "contacts", "tasks", "activities", "company_list", "contact_list"],
    joins: ["recruiting"],
  },

  // Jobs, submissions and everything up to the placement.
  recruiting: {
    files: [
      "lib/bulk", "lib/interviews", "lib/recruiting", "lib/stages", "lib/submission-rules", "lib/timeline",
      "app/app/jobs/", "app/app/job-actions", "app/app/submissions/", "app/app/submission-actions", "app/app/pipeline/", "app/app/move-actions", "app/app/interview-actions",
      "app/app/_lib/action-helpers", "app/app/_components/board", "app/app/_components/event-text", "app/app/_components/interviews", "app/app/_components/job-",
      "app/app/_components/similar-jobs", "app/app/_components/stage-menu", "app/app/_components/status", "app/app/_components/submission-", "app/app/_components/timeline",
      "app/w/[id]/_recruiting/", "app/w/[id]/candidates/", "app/w/[id]/interviews/", "app/w/[id]/jobs/", "app/w/[id]/placements/", "app/w/[id]/submissions/",
    ],
    // _lib/action-helpers holds what every action in /app needs, next to the questions about submissions. Next step: move the first part to shared.
    open: [
      "app/app/_lib/action-helpers", "lib/bulk", "lib/interviews", "lib/recruiting", "lib/stages", "lib/submission-rules", "app/app/job-actions", "app/app/submission-actions", "app/app/move-actions",
      "app/app/interview-actions", "app/app/_components/status", "app/app/_components/submission-rows", "app/w/[id]/_recruiting/actions",
    ],
    tables: [
      "jobs", "submissions", "job_events", "job_list", "submission_list", "candidates", "candidate_checks", "interviews", "offers", "placements",
    ],
    joins: ["crm", "matching"],
  },

  // Money. Every rule and every write is a database function.
  finance: {
    files: ["lib/finance", "app/w/[id]/_finance/", "app/w/[id]/finance/"],
    open: ["lib/finance"],
    tables: [
      "placement_terms", "work_entries", "invoices", "invoice_lines", "payments", "expenses", "split_agreements", "split_shares", "allocations", "allocation_lines",
      "allocation_items",
    ],
    joins: [],
  },

  // What a person is looking for, their resumes, and how well a job fits.
  matching: {
    files: [
      "lib/job-import", "lib/job-score", "lib/job-search", "lib/link-reader/", "lib/requirements-review", "app/app/jobs/import/", "app/app/jobs/new/capture-actions",
      "app/app/profile-facts/", "app/app/resumes/", "app/app/resume-actions", "app/app/search-actions", "app/app/_components/match-card",
      "app/app/_components/requirements-form", "app/app/_components/resume-data", "app/app/_components/search-data",
    ],
    open: [
      "lib/job-score", "lib/job-search", "app/app/jobs/new/capture-actions", "app/app/resume-actions", "app/app/search-actions", "app/app/_components/match-card",
      "app/app/_components/resume-data",
    ],
    tables: ["resumes", "resume_versions", "resume_files", "profile_facts", "search_preferences", "interview_questions", "job_scores", "link_reads"],
    joins: ["crm", "recruiting"],
  },

  gmail: {
    files: ["lib/gmail", "lib/recruiters", "app/auth/google/", "app/app/gmail-actions", "app/app/contacts/suggestions/"],
    open: ["lib/gmail.ts", "lib/gmail-sync", "app/app/gmail-actions"],
    tables: ["gmail_connections", "gmail_suggestions"],
    joins: [],
  },

  // Filters, saved views, columns and the search panel, for every list.
  lists: {
    files: [
      "lib/activity-period", "lib/export", "lib/filter", "lib/list-defs", "lib/search", "lib/views", "app/app/filter-actions", "app/app/search/", "app/app/view-actions",
      "app/app/_components/column-picker", "app/app/_components/filter-", "app/app/_components/list-", "app/app/_components/page-filter", "app/app/_components/search-box",
      "app/app/_components/search-overview", "app/app/_components/search-results", "app/app/_components/view-bar",
    ],
    open: [""],
    tables: ["saved_views", "page_filters"],
    joins: ["crm", "recruiting"],
  },

  // Pages that put several modules together. They own no table.
  pages: {
    files: [
      "app/page.tsx", "app/layout.tsx", "app/error.tsx", "app/not-found.tsx", "app/favicon", "app/icon", "app/api/health/", "app/privacy/", "app/terms/",
      "app/app/page.tsx", "app/app/layout.tsx", "app/app/error.tsx", "app/app/loading.tsx", "app/app/not-found.tsx", "app/app/today/", "app/app/settings/", "app/app/export/",
      "app/app/_components/alerts", "app/app/_components/dashboard-data", "app/app/_components/nav",
      "app/w/[id]/page.tsx", "app/w/[id]/layout.tsx", "app/w/[id]/nav.tsx",
    ],
    open: ["app/app/_components/alerts"],
    tables: [],
    joins: ["crm", "recruiting"],
  },
};

// Parts of src that never import each other, whatever the module. `from` may not import `to`.
export const LAYERS = [
  { from: "lib/", to: "app/" },
  { from: "lib/", to: "components/" },
  { from: "components/", to: "app/" },
  { from: "app/app/", to: "app/w/" },
  { from: "app/w/", to: "app/app/" },
];
