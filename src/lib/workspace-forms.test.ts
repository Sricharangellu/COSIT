import { describe, expect, it } from "vitest";
import { safeNext } from "./next-path";
import { inviteSchema, parseForm, workspaceSchema } from "./validation";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("safeNext", () => {
  const token = "a".repeat(64);
  it("accepts an invitation link", () => expect(safeNext(`/invite/${token}`)).toBe(`/invite/${token}`));
  it.each(["https://evil.example", "//evil.example", `//evil.example/invite/${token}`, `/invite/${token}/..//x`, "/app", null, ["x"]])(
    "refuses %s",
    (v) => expect(safeNext(v)).toBeNull(),
  );
});

describe("forms", () => {
  it("trims a workspace name", () =>
    expect(parseForm(workspaceSchema, form({ type: "personal", name: "  Me " })).data).toEqual({ type: "personal", name: "Me" }));
  it("refuses an unknown workspace type", () =>
    expect(parseForm(workspaceSchema, form({ type: "admin", name: "Me" })).error?.error).toBe("Choose who the workspace is for"));
  it("refuses a blank name", () =>
    expect(parseForm(workspaceSchema, form({ type: "personal", name: "  " })).error?.error).toBe("Name is required"));
  it("refuses a bad email", () =>
    expect(parseForm(inviteSchema, form({ email: "nope", role: "member" })).error?.error).toBe("Enter a valid email address"));
});
