import { describe, expect, it } from "vitest";
import { mayRead } from "./robots";

const ME = "COSIT-LinkReader/1.0";
const may = (robots: string, path: string) => mayRead(robots, path, ME);

describe("mayRead", () => {
  it("allows everything without rules", () => {
    for (const robots of ["", "User-agent: *\nDisallow:", "Disallow: /", "<html>not robots</html>", "User-agent: OtherBot\nDisallow: /", "Sitemap: https://example.com/map.xml"]) expect(may(robots, "/jobs/1"), robots).toBe(true);
  });

  it("obeys the rules for everyone, unless it is named itself", () => {
    expect(may("User-agent: *\nDisallow: /", "/")).toBe(false);
    expect(may("User-agent: *\nDisallow: /\n\nUser-agent: cosit-linkreader\nDisallow: /private", "/jobs")).toBe(true);
    expect(may("User-agent: *\nDisallow: /\n\nUser-agent: cosit-linkreader\nDisallow: /private", "/private/1")).toBe(false);
    expect(may("User-agent: COSIT-LinkReader/2.0\nDisallow: /\nUser-agent: *\nAllow: /", "/jobs")).toBe(false);
    // Named without any rule: nothing is forbidden.
    expect(may("User-agent: *\nDisallow: /\n\nUser-agent: COSIT-LinkReader\nDisallow:", "/jobs")).toBe(true);
    expect(may("User-agent: COSIT\nDisallow: /", "/jobs")).toBe(true);
  });

  it("joins the groups for one name, and names that share a group", () => {
    const robots = "User-agent: A\nUser-agent: COSIT-LinkReader\nDisallow: /a\n\nUser-agent: B\nDisallow: /\n\nUser-agent: COSIT-LinkReader\nDisallow: /b";
    expect([may(robots, "/a"), may(robots, "/b"), may(robots, "/c")]).toEqual([false, false, true]);
  });

  it("takes the longest rule, and Allow in a tie", () => {
    const robots = "User-agent: *\nDisallow: /jobs\nAllow: /jobs/public\nDisallow: /jobs/public/old\nAllow: /same\nDisallow: /same";
    expect(["/jobs/1", "/jobs/public/1", "/jobs/public/old/1", "/same", "/other"].map((p) => may(robots, p))).toEqual([false, true, false, true, true]);
    expect(may("User-agent: *\nDisallow: /x\nAllow: /x", "/x")).toBe(true);
  });

  it("understands * and $", () => {
    const robots = "User-agent: *\nDisallow: /*.pdf$\nDisallow: /*?*print=\nDisallow: /exact$\nDisallow: /a*b*c$";
    expect(["/x.pdf", "/x.pdf?y", "/j?a=1&print=2", "/exact", "/exact/1", "/a1b2c", "/a1b2c3", "/abc", "/ac"].map((p) => may(robots, p))).toEqual([false, true, false, false, true, false, true, false, true]);
  });

  it("does not care about case of keys, comments, line endings, a byte order mark or the spelling of a path", () => {
    expect(may("\ufeffUSER-AGENT : * # all\r\nDISALLOW : /secret # no\r\n", "/secret/1")).toBe(false);
    expect(may("User-agent: *\rDisallow: /a", "/a")).toBe(false);
    expect(may("User-agent: *\nDisallow: /%7ejobs", "/~jobs/1")).toBe(false);
    expect(may("User-agent: *\nDisallow: /büro", "/b%c3%bcro")).toBe(false);
    expect(may("User-agent: *\nDisallow: /Jobs", "/jobs")).toBe(true);
  });

  it("does not read a site with more rules than anyone writes", () => {
    const rules = (n: number) => "Allow: /jobs\n".repeat(n);
    expect(may(`User-agent: *\n${rules(5000)}`, "/jobs")).toBe(true);
    expect(may(`User-agent: *\n${rules(5001)}`, "/jobs")).toBe(false);
    // Only the rules that count for COSIT.
    expect(may(`User-agent: Other\n${rules(6000)}`, "/jobs")).toBe(true);
  });

  it.each([
    ["wildcards", `User-agent: *\n${`Disallow: /${"*a".repeat(200)}*b$\n`.repeat(240)}`],
    ["pieces that nearly fit", `User-agent: *\n${`Disallow: /*${"a".repeat(900)}b\n`.repeat(108)}`],
    ["the same name again and again", "user-agent:*\n".repeat(3000) + "allow:/\n".repeat(7600)],
    ["our name again and again", "user-agent:cosit-linkreader\n".repeat(1500) + "allow:/\n".repeat(7200)],
    ["a group for every rule", "user-agent:*\nallow:/\n".repeat(4700)],
    ["one long rule", `User-agent: *\nDisallow: /${"%zz%41ü".repeat(12_000)}`],
  ])("stays fast with %s", (_, robots) => {
    const start = performance.now();
    may(robots, `/${"a".repeat(1990)}`);
    expect(performance.now() - start).toBeLessThan(300);
  });
});
