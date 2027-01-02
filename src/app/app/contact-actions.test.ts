import { beforeEach, describe, expect, it, vi } from "vitest";
import { ID, OWNER, SENT_AT, VENDOR, db, form, from, startEachTest, submission, testDeletingFrom, type Row } from "./_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "UTC" }));
const { requireUser } = await import("@/lib/auth");
const { CONTACT_FORM, seenOf } = await import("@/lib/seen");
const { archiveContact, createContact, deleteContact, updateContact } = await import("./contact-actions");

startEachTest();

testDeletingFrom({ table: "contacts", column: "contact_id", remove: deleteContact, id: OWNER, keeps: ["job_id", "submission_id", "company_id"] });

describe("deleting the recruiter of a submission", () => {
  const entry = (): Row => ({ id: "call", contact_id: OWNER, job_id: "other", company_id: null, submission_id: null });
  beforeEach(() => {
    db.tables.contacts = [{ id: OWNER }];
    db.tables.activities = [entry()];
    submission().recruiter_id = OWNER;
  });

  it("is refused once it was sent, says to archive, and takes nothing off the history", async () => {
    submission().submitted_at = SENT_AT;
    db.refuse = (table, change) => (table === "contacts" && change === "delete" ? "P0001" : null); // as the database does
    expect((await deleteContact({}, form({ id: OWNER }))).error).toMatch(/^Nothing was deleted\. .*was sent.*Archive this contact instead\.$/);
    expect(db.tables.contacts).toHaveLength(1);
    expect(db.tables.activities).toEqual([entry()]);
  });
  it("still works while nothing was sent", async () => {
    await expect(deleteContact({}, form({ id: OWNER }))).rejects.toThrow("redirect /app/contacts");
  });
  it("deletes nothing when the submissions cannot be read", async () => {
    db.refuse = (table, change) => (table === "submissions" && change === "read" ? "57014" : null);
    expect((await deleteContact({}, form({ id: OWNER }))).error).toBe("Nothing was deleted. Please try again. Reference: abcd1234");
    expect(db.tables.activities).toEqual([entry()]);
  });
});

describe("saving a contact", () => {
  const RITA = "8f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
  const NEW_VENDOR = "9f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
  const rita = () => db.tables.contacts!.find((c) => c.id === RITA)!;
  const opened = (values: Record<string, string>) => form({ $seen: seenOf(rita(), CONTACT_FORM), ...values });
  beforeEach(() => {
    db.tables.contacts = [{ id: RITA, full_name: "Rita Verma", email: "rita@old.invalid", phone: "(555) 010-7150", company_id: VENDOR, archived_at: null }];
    // The view: the same rows with the name of the company. The filter itself is tested in src/lib/vendors.test.ts and in the browser.
    const view = () => {
      db.tables.contact_list = db.tables.contacts!.map((c) => ({ ...c, company_name: c.company_id === VENDOR ? "TechStaff" : null, submission_count: 2 }));
      const query = Object.assign(from("contact_list"), { or: () => query, order: () => query });
      return query;
    };
    vi.mocked(requireUser).mockResolvedValue({ supabase: { from: (t: string) => (t === "contact_list" ? view() : from(t)) }, user: { id: "u1" } } as never);
  });

  it("shows who may be the same person, with the reasons, and saves nothing", async () => {
    const result = await createContact({}, form({ full_name: "rita verma", email: "", phone: "555 010 7150" }));
    expect(result.similar).toMatchObject([{ label: "Rita Verma", href: `/app/contacts/${RITA}`, reasons: ["same phone", "same name"], lines: ["TechStaff", "2 submissions"] }]);
    expect(result.similar![0]).not.toHaveProperty("archivedId");
    expect(db.tables.contacts).toHaveLength(1);
  });
  it("saves the second one when the person says so", async () => {
    expect(await createContact({}, form({ full_name: "Rita Verma", $allowDuplicate: "1" }))).toEqual({ ok: true });
    expect(db.tables.contacts).toHaveLength(2);
  });
  it("saves nothing when it cannot be checked", async () => {
    db.refuse = (table) => (table === "contact_list" ? "57014" : null);
    expect((await createContact({}, form({ full_name: "Omar" }))).error).toMatch(/^We couldn't check for a similar contact\. Nothing was saved\..*Reference: abcd1234/);
    expect(db.tables.contacts).toHaveLength(1);
  });
  it("offers to bring back an archived one, and does", async () => {
    rita().archived_at = "2026-01-01T00:00:00Z";
    expect((await createContact({}, form({ full_name: "Rita Verma" }))).similar).toMatchObject([{ archivedId: RITA }]);
    await expect(createContact({}, form({ full_name: "Rita Verma", $bringBack: RITA }))).rejects.toThrow(`redirect /app/contacts/${RITA}`);
    expect(rita().archived_at).toBeNull();
  });
  it("does not ask about the person being edited, nor again about someone accepted before", async () => {
    db.tables.contacts!.push({ ...rita(), id: OWNER });
    const same = { id: RITA, full_name: "Rita Verma", phone: "(555) 010-7150", company_id: VENDOR };
    expect(await updateContact({}, opened({ ...same, email: "rita@old.invalid", title: "Lead" }))).toMatchObject({ ok: true });
    expect((await updateContact({}, opened({ ...same, email: "RITA@old.invalid" }))).similar).toMatchObject([{ reasons: ["same email"] }]);
  });
  it("says how many open submissions stay with the old vendor", async () => {
    Object.assign(submission(), { recruiter_id: RITA, vendor_id: VENDOR });
    db.tables.submissions!.push({ ...submission(), id: "closed", status: "rejected" }, { ...submission(), id: "elsewhere", vendor_id: NEW_VENDOR });
    const saved = await updateContact({}, opened({ id: RITA, full_name: "Rita Verma", email: "rita@old.invalid", phone: "(555) 010-7150", company_id: NEW_VENDOR }));
    expect(saved).toEqual({ ok: true, message: "Saved. 1 open submission stays with TechStaff, and Rita Verma is still the recruiter." });
    expect(db.tables.submissions!.map((s) => s.vendor_id)).toEqual([VENDOR, VENDOR, NEW_VENDOR]);
  });
  it("does not overwrite what was saved elsewhere", async () => {
    const page = opened({ id: RITA, full_name: "Rita Verma", email: "rita@old.invalid", phone: "(555) 010-7150", company_id: VENDOR, title: "Lead" });
    rita().company_id = NEW_VENDOR;
    const result = await updateContact({}, page);
    expect(result).toEqual({ error: expect.stringMatching(/^Nothing was saved\. Changed elsewhere .*: Company\./), seen: { company_id: expect.any(String) } });
    expect(rita()).toMatchObject({ company_id: NEW_VENDOR });
    expect(rita()).not.toHaveProperty("title");
  });
  it("is archived and brought back, and says so when it is gone", async () => {
    await archiveContact({}, form({ id: RITA, $archive: "1" }));
    expect(rita().archived_at).toMatch(/^\d{4}-/);
    await archiveContact({}, form({ id: RITA, $archive: "0" }));
    expect(rita().archived_at).toBeNull();
    expect((await archiveContact({}, form({ id: ID, $archive: "1" }))).error).toMatch(/no longer exists/);
  });
});
