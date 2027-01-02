import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
const { REQUIREMENTS_FORM, seenOf } = await import("@/lib/seen");
const { saveRequirements } = await import("./search-actions");

const JOB = "11111111-1111-4111-8111-111111111111";
const OPENED = { skills: ["Python"], preferred_skills: [], min_years: 2, updated_at: "a" };
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries({ id: JOB, skills: "Python, COBOL", preferred_skills: "", min_years: "3", $seen: seenOf(OPENED, REQUIREMENTS_FORM), ...values })) data.set(name, value);
  return data;
};

describe("saving what a job asks for", () => {
  let updates: unknown[];
  let rows: { id: string }[];
  let job: object | null;

  beforeEach(() => {
    [updates, rows, job] = [[], [{ id: JOB }], OPENED];
    const table = {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: job, error: null }) }) }),
      update: (values: unknown) => {
        updates.push(values);
        return { eq: () => ({ eq: () => ({ select: async () => ({ data: rows, error: null }) }) }) };
      },
    };
    vi.mocked(revalidatePath).mockClear();
    vi.mocked(jobSearchEnabled).mockReturnValue(true);
    vi.mocked(requireUser).mockResolvedValue({ supabase: { from: () => table } } as never);
  });

  it("saves the fields of the form, and never what the description says", async () => {
    await expect(saveRequirements({}, form({}))).resolves.toMatchObject({ ok: true });
    expect(updates).toEqual([{ skills: ["Python", "COBOL"], preferred_skills: [], min_years: 3 }]);
  });

  it("refuses the old button that read the description and saved at once", async () => {
    await expect(saveRequirements({}, form({ $read: "1" }))).resolves.toMatchObject({ error: expect.stringContaining("Nothing was saved") });
    expect(updates).toEqual([]);
  });

  it("does not overwrite what was saved elsewhere, and leaves the form as it is", async () => {
    job = { ...OPENED, skills: ["Rust"] };
    expect(await saveRequirements({}, form({}))).toEqual({ error: "Nothing was saved. Changed elsewhere after you opened this form: Required skills. Copy what you typed, reload the page and try again." });
    expect(updates).toEqual([]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("gives up when another save is always faster", async () => {
    rows = [];
    expect((await saveRequirements({}, form({}))).error).toMatch(/^Nothing was saved: .*Try again\.$/);
    expect(updates).toHaveLength(2);
  });

  it("says when the job is gone", async () => {
    job = null;
    await expect(saveRequirements({}, form({}))).resolves.toMatchObject({ error: expect.stringContaining("no longer exists") });
  });

  it("does nothing while the job search is off", async () => {
    vi.mocked(jobSearchEnabled).mockReturnValue(false);
    await expect(saveRequirements({}, form({}))).rejects.toThrow("redirect /app");
    expect(updates).toEqual([]);
  });
});
