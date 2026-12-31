import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
const { saveRequirements } = await import("./search-actions");

const JOB = "11111111-1111-4111-8111-111111111111";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries({ id: JOB, skills: "Python, COBOL", preferred_skills: "", min_years: "3", ...values })) data.set(name, value);
  return data;
};

describe("saving what a job asks for", () => {
  let updates: unknown[];
  let rows: { id: string }[];

  beforeEach(() => {
    [updates, rows] = [[], [{ id: JOB }]];
    const table = {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { description: "Requirements\nRust" }, error: null }) }) }),
      update: (values: unknown) => {
        updates.push(values);
        return { eq: () => ({ select: async () => ({ data: rows, error: null }) }) };
      },
    };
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

  it("says when the job is gone and no row was changed", async () => {
    rows = [];
    await expect(saveRequirements({}, form({}))).resolves.toMatchObject({ error: expect.stringContaining("no longer exists") });
  });

  it("does nothing while the job search is off", async () => {
    vi.mocked(jobSearchEnabled).mockReturnValue(false);
    await expect(saveRequirements({}, form({}))).rejects.toThrow("redirect /app");
    expect(updates).toEqual([]);
  });
});
