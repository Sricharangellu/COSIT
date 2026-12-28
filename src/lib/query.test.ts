import { expect, it } from "vitest";
import { codeOf } from "./log";
import { ReadError, maybe, must } from "./query";

const refused = { data: null, error: { code: "57014", message: "canceling: Ann Smith" } };

it("returns the data, and tells nothing found from a failure", () => {
  expect(must({ data: [], error: null })).toEqual([]);
  expect(maybe({ data: null, error: null })).toBeNull();
  expect(maybe({ data: null, error: { code: "22P02" } })).toBeNull();
  expect(() => must(refused)).toThrow(ReadError);
  expect(() => maybe(refused)).toThrow("Could not load (57014)");
  expect(codeOf(new ReadError(refused.error))).toBe("57014");
});
