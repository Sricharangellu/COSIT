import { afterEach, describe, expect, it, vi } from "vitest";
import { codeOf, logError } from "./log";
import { recordError } from "./record-error";

vi.mock("./record-error", () => ({ recordError: vi.fn(), finishLater: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

describe("codeOf", () => {
  it("keeps codes and class names", () => {
    expect(codeOf({ code: "23505", message: "x" })).toBe("23505");
    expect(codeOf({ code: "PGRST116" })).toBe("PGRST116");
    expect(codeOf("over_email_send_rate_limit")).toBe("over_email_send_rate_limit");
    expect(codeOf(new TypeError("x"))).toBe("TypeError");
  });
  it("drops anything that could be somebody's text", () => {
    for (const e of ["ann@example.com", "Ann Smith", { code: "Key (email)=(ann@example.com)" }, { code: 5 }, null, undefined, "x".repeat(60)]) expect(codeOf(e)).toBe("unknown");
  });
});

it("logs and records a reference but no values", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const reference = logError("personal records", Object.assign(new Error("Ann Smith, token abc123"), { code: "22001", details: "Failing row contains (ann@example.com)" }));
  expect(reference).toMatch(/^[0-9a-f]{8}$/);
  const line = String(log.mock.calls[0]);
  expect(JSON.parse(line)).toEqual({ level: "error", place: "personal records", code: "22001", reference });
  expect(line).not.toMatch(/Ann|abc123|example/);
  expect(vi.mocked(recordError).mock.calls).toEqual([["personal records", "22001", reference]]);
});
