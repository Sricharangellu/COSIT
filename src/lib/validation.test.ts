import { describe, expect, it } from "vitest";
import {
  companySchema,
  contactSchema,
  forgotPasswordSchema,
  jobSchema,
  parseForm,
  resetPasswordSchema,
  submissionSchema,
  taskSchema,
} from "./validation";

const fd = (obj: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) f.set(k, v);
  return f;
};

describe("parseForm", () => {
  it("trims text and turns empty optional fields into null", () => {
    const r = parseForm(companySchema, fd({ name: "  Vendor A ", kind: "vendor", website: "", notes: "" }));
    expect(r.data).toEqual({ name: "Vendor A", kind: "vendor", website: null, location: null, notes: null });
  });

  it("returns a readable error for missing required fields", () => {
    const r = parseForm(companySchema, fd({ name: " ", kind: "vendor" }));
    expect(r.error?.error).toBe("Name is required");
    expect(r.error?.fieldErrors?.name).toBeDefined();
  });

  it("rejects unknown enum values", () => {
    expect(parseForm(companySchema, fd({ name: "X", kind: "hacker" })).error).toBeDefined();
  });

  it("ignores framework fields that start with $", () => {
    const r = parseForm(companySchema, fd({ name: "X", kind: "client", $ACTION_ID_abc: "1", $redirect: "detail" }));
    expect(r.data).toBeDefined();
    expect(r.data).not.toHaveProperty("$redirect");
  });
});

describe("contactSchema", () => {
  it("validates email and links", () => {
    expect(parseForm(contactSchema, fd({ full_name: "John", email: "not-an-email" })).error?.error).toMatch(/email/i);
    expect(parseForm(contactSchema, fd({ full_name: "John", linkedin_url: "javascript:alert(1)" })).error).toBeDefined();
    expect(parseForm(contactSchema, fd({ full_name: "John", company_id: "not-a-uuid" })).error).toBeDefined();
    const ok = parseForm(contactSchema, fd({ full_name: "John", email: "john@vendor.com", company_id: "" }));
    expect(ok.data?.company_id).toBeNull();
    expect(ok.data?.email).toBe("john@vendor.com");
  });
});

describe("jobSchema", () => {
  it("accepts an empty work mode and defaults status", () => {
    const r = parseForm(jobSchema, fd({ title: "Power BI Developer", employment_type: "contract", work_mode: "" }));
    expect(r.data?.work_mode).toBeNull();
    expect(r.data?.status).toBe("open");
  });
});

describe("submissionSchema", () => {
  const job_id = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
  it("parses rates with $ and commas", () => {
    const r = parseForm(submissionSchema, fd({ job_id, rate: "$1,250.50", status: "submitted" }));
    expect(r.data?.rate).toBe(1250.5);
    expect(r.data?.vendor_id).toBeNull();
  });
  it("rejects negative and non-numeric rates", () => {
    expect(parseForm(submissionSchema, fd({ job_id, rate: "-5" })).error).toBeDefined();
    expect(parseForm(submissionSchema, fd({ job_id, rate: "abc" })).error).toBeDefined();
  });
  it("requires a job", () => {
    expect(parseForm(submissionSchema, fd({ rate: "60" })).error).toBeDefined();
  });
});

describe("taskSchema", () => {
  it("converts a datetime-local value to ISO and rejects garbage", () => {
    const r = parseForm(taskSchema, fd({ title: "Call John", due_at: "2026-12-22T10:30" }));
    expect(r.data?.due_at).toMatch(/^2026-12-22T/);
    expect(parseForm(taskSchema, fd({ title: "Call John", due_at: "tomorrow-ish" })).error).toBeDefined();
  });
});

describe("password reset schemas", () => {
  const reset = (password: string, confirm_password: string) =>
    parseForm(resetPasswordSchema, fd({ password, confirm_password, access_token: "a", refresh_token: "r" }));

  it("accepts a valid email and rejects a malformed one", () => {
    expect(parseForm(forgotPasswordSchema, fd({ email: "sam@example.com" })).data).toBeDefined();
    expect(parseForm(forgotPasswordSchema, fd({ email: "sam@" })).error?.error).toBe("Enter a valid email address");
  });
  it("accepts matching passwords", () => {
    expect(reset("long-enough", "long-enough").data).toBeDefined();
  });
  it("rejects short and mismatched passwords", () => {
    expect(reset("short", "short").error?.error).toBe("Use at least 8 characters");
    expect(reset("long-enough", "different-one").error?.fieldErrors?.confirm_password).toBe("Passwords don't match");
  });
});
