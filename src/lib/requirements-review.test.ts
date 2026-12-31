import { describe, expect, it } from "vitest";
import { understand } from "./job-score";
import { reviewRequirements } from "./requirements-review";

const now = { skills: "Python, COBOL", preferred_skills: "Go", min_years: "3" };

describe("reviewing what a description asks for", () => {
  it("proposes what was read and names the changed fields", () => {
    const review = reviewRequirements(understand("Requirements\n5+ years of experience with Python\nNice to have\nKubernetes"), now);
    expect(review).toMatchObject({ fields: { skills: "Python", preferred_skills: "Kubernetes", min_years: "5" }, changed: ["skills", "preferred_skills", "min_years"] });
    expect(review.note).toBe("Changed: required skills, preferred skills and years of experience. Check the fields, then press Save requirements.");
  });

  it("keeps a field for which nothing was found, and says so", () => {
    const review = reviewRequirements(understand("Requirements\nPython"), now);
    expect(review).toMatchObject({ fields: { skills: "Python", preferred_skills: "Go", min_years: "3" }, changed: ["skills"] });
    expect(review.note).toContain("names no preferred skills or years of experience that COSIT recognizes, so those fields stay as before.");
  });

  it("never empties the form when nothing can be read", () => {
    const review = reviewRequirements(understand("Come and join us."), now);
    expect(review).toMatchObject({ fields: now, changed: [] });
    expect(review.note).toBe("Nothing changed. The description names no required skills, preferred skills or years of experience that COSIT recognizes.");
  });

  it("sees no change in another order or other capitals", () => {
    const review = reviewRequirements(understand("Requirements\nPython and PyTorch"), { ...now, skills: "pytorch;\nPython" });
    expect(review).toMatchObject({ fields: { skills: "pytorch;\nPython" }, changed: [] });
    expect(review.note).toMatch(/^Nothing changed: the fields already hold/);
  });

  it("names the changes since the first reading when the description is read twice", () => {
    const found = understand("Requirements\nPython");
    const first = reviewRequirements(found, now);
    expect(reviewRequirements(found, first.fields, now)).toEqual(first);
    expect(reviewRequirements(found, { ...first.fields, min_years: "9" }, now)).toMatchObject({ fields: { skills: "Python", min_years: "9" }, changed: ["skills", "min_years"] });
  });

  it("never leaves a skill in both lists", () => {
    const review = reviewRequirements(understand("Requirements\nPyTorch"), { ...now, preferred_skills: "Go, pytorch" });
    expect(review).toMatchObject({ fields: { skills: "PyTorch", preferred_skills: "Go" }, changed: ["skills", "preferred_skills"] });
    expect(review.note).not.toContain("as before");
    expect(reviewRequirements(understand("Nice to have\nPython, Kubernetes"), now).fields).toMatchObject({ skills: "Python, COBOL", preferred_skills: "Kubernetes" });
  });

  it("says when skills are only mentioned", () => {
    expect(reviewRequirements(understand("You will use Rust daily"), now).note).toContain("no clear list of requirements");
  });
});
