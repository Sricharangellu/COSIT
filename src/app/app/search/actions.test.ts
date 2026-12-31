import { beforeEach, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/auth";
import { quickSearch } from "./actions";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));

const answer = vi.fn();
const rpc = vi.fn((...call: unknown[]) => ({ abortSignal: (limit: AbortSignal) => answer(limit, ...call) }));
const log = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireUser).mockResolvedValue({ supabase: { rpc }, user: { id: "u1" } } as never);
});

it("asks for five of each group, with the stages that were named and a time limit", async () => {
  answer.mockResolvedValue({ data: [{ id: "1" }], error: null });
  expect(await quickSearch("  Interview ")).toEqual({ hits: [{ id: "1" }] });
  expect(rpc).toHaveBeenCalledWith("search_all", { p_query: "Interview", p_stages: ["interview"], p_limit: 5 });
  expect(answer.mock.calls[0]![0]).toBeInstanceOf(AbortSignal);
});

it("a failure is not an empty answer, and the log does not hold what was typed", async () => {
  answer.mockResolvedValue({ data: null, error: { code: "57014", message: "canceled: ann@private.test" } });
  expect(await quickSearch("ann@private.test")).toEqual({ failed: true });
  expect(log).toHaveBeenCalledOnce();
  expect(String(log.mock.calls)).toContain("57014");
  expect(String(log.mock.calls)).not.toContain("private");
});

it.each(["a", "", null, 7, { toString: "x" }])("%j is too short and does not reach the database", async (text) => {
  expect(await quickSearch(text)).toEqual({ hits: [] });
  expect(requireUser).toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it("asks nothing without a person", async () => {
  vi.mocked(requireUser).mockRejectedValue(new Error("redirect /login"));
  await expect(quickSearch("ann")).rejects.toThrow("redirect");
  expect(rpc).not.toHaveBeenCalled();
});
