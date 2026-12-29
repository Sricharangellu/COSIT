import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { notFound, redirect } from "next/navigation";
import { keepForm } from "./action-form";

beforeEach(() => void vi.stubGlobal("window", {})); // as in a browser
afterEach(() => vi.unstubAllGlobals());
const run = (error: unknown) => keepForm(async () => { throw error; }, () => "text")({}, new FormData());

it("turns a lost connection into a message", async () => {
  expect(await run(new TypeError("Failed to fetch"))).toEqual({ error: "We couldn't reach COSIT. Your text is still here. It may already be saved: open COSIT in a new tab to check before you try again." });
  expect((await keepForm(async () => { throw new TypeError("x"); }, () => null)({}, new FormData())).error).toBe("We couldn't reach COSIT. Check whether it worked, then try again.");
});
it("gives the reference when the server had a problem", async () => {
  expect((await run(Object.assign(new Error("x"), { digest: "1234567890" }))).error).toMatch(/Your text is still here.*Reference: 1234567890$/);
});
it("passes redirects and not-found on", async () => {
  const caught = (go: () => never) => { try { return go(); } catch (e) { return e; } };
  for (const signal of [caught(() => redirect("/app")), caught(() => notFound())]) await expect(run(signal)).rejects.toBe(signal);
});
it("returns the answer of the action", async () => {
  expect(await keepForm(async () => ({ ok: true }), () => null)({}, new FormData())).toEqual({ ok: true });
});
