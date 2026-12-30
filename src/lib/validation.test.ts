import { describe, expect, it } from "vitest";
import { companySchema, contactSchema, jobSchema, parseForm, submissionSchema, taskSchema } from "./validation";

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

describe("companySchema", () => {
  const vendor = { name: "X", kind: "vendor" };
  it("leaves alone what the form does not have, and empties what is empty", () => {
    expect(Object.keys(parseForm(companySchema, fd(vendor)).data!)).toEqual(["name", "kind", "website", "location", "notes"]);
    expect(parseForm(companySchema, fd({ ...vendor, relationship: "", address: "", email: "", phone: "" })).data).toMatchObject({ relationship: null, address: null, email: null, phone: null });
  });
  it("knows four relationships, and checks the email address", () => {
    expect(parseForm(companySchema, fd({ ...vendor, relationship: "avoid" })).data?.relationship).toBe("avoid");
    expect(parseForm(companySchema, fd({ ...vendor, relationship: "friend" })).error?.fieldErrors).toHaveProperty("relationship");
    expect(parseForm(companySchema, fd({ ...vendor, email: "nobody" })).error?.fieldErrors).toHaveProperty("email");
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
  it("rejects a rate without digits, and keeps empty and 0", () => {
    for (const rate of ["$", ",", "$ ,"]) expect(parseForm(submissionSchema, fd({ job_id, rate })).error?.fieldErrors?.rate).toBe("Enter a valid amount");
    expect(parseForm(submissionSchema, fd({ job_id, rate: " " })).data?.rate).toBeNull();
    expect(parseForm(submissionSchema, fd({ job_id, rate: "$0" })).data?.rate).toBe(0);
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
