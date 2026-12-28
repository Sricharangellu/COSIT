import { expect, it } from "vitest";
import { skillsNamed } from "./job-score";
import { diffLines } from "./text-diff";

const show = (a: string, b: string) => diffLines(a, b)?.map((l) => ({ same: " ", added: "+", removed: "-" })[l.kind] + l.text);

it("compares line by line", () => {
  expect(show("a\nb\nc\nd", "a\nx\nc\nd\ne")).toEqual([" a", "-b", "+x", " c", " d", "+e"]);
  expect(show("same", "same")).toEqual([" same"]);
  expect(show("a\r\nb  ", "a\nb")).toEqual([" a", " b"]);
  expect(show("", "a")).toEqual(["-", "+a"]);
});
it("gives up on texts that are too long and too different", () => {
  const many = (p: string) => Array.from({ length: 3000 }, (_, i) => p + i).join("\n");
  expect(diffLines(many("a"), many("b"))).toBeNull();
  expect(diffLines(many("a"), `${many("a")}\nend`)).toHaveLength(3001);
});
it("finds skills in a resume by exact words", () => {
  expect(skillsNamed("Built with k8s, Postgres and COBOL.", ["Kubernetes", "PostgreSQL", "cobol", "Java", "SQL"])).toEqual(["Kubernetes", "PostgreSQL", "cobol"]);
  expect(skillsNamed("JavaScript", ["Java"])).toEqual([]);
  expect(skillsNamed("Go", ["Go", ""])).toEqual(["Go"]);
});
