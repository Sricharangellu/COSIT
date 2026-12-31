import { describe, expect, it } from "vitest";
import { newJobSchema, parseForm } from "@/lib/validation";
import { PART_LABEL, readPosting } from "./posting";

const url = new URL("https://careers.example.com/jobs/4711?lang=en");
const script = (data: unknown) => `<script type="application/ld+json">${typeof data === "string" ? data : JSON.stringify(data).replace(/<\//g, "<\\/")}</script>`;
const job = (more: object = {}) => ({ "@context": "https://schema.org", "@type": "JobPosting", title: "Data Engineer", ...more });
const read = (more: object = {}, page = url) => readPosting(`<html><head>${script(job(more))}</head></html>`, page);

const FULL = {
  title: "Senior Data Engineer &amp; Analyst",
  hiringOrganization: { "@type": "Organization", name: "Invented Foods, Inc." },
  identifier: { "@type": "PropertyValue", name: "Invented Foods", value: "R-4711" },
  jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Dallas", addressRegion: "TX", addressCountry: "US" } },
  jobLocationType: "TELECOMMUTE",
  employmentType: ["FULL_TIME"],
  datePosted: "2026-12-01T08:00:00Z",
  baseSalary: { "@type": "MonetaryAmount", currency: "USD", value: { "@type": "QuantitativeValue", minValue: 120000, maxValue: 150000, unitText: "YEAR" } },
  description: "<p>We build data tools.</p><h2>Requirements</h2><ul><li>5+ years of experience with Python</li><li>SQL</li></ul><h3>Nice to have</h3><ul><li>Kafka</li></ul>",
};

describe("readPosting with JobPosting data", () => {
  it("fills the form", () => {
    expect(read(FULL)).toEqual({
      found: "posting",
      missing: [],
      fields: {
        title: "Senior Data Engineer & Analyst",
        company_name: "Invented Foods, Inc.",
        source_url: url.href,
        reference_id: "R-4711",
        location: "Dallas, TX, US",
        work_mode: "remote",
        employment_type: "full_time",
        pay_note: "USD 120,000 to 150,000 per year",
        salary_min: "120000",
        salary_max: "150000",
        salary_unit: "annual",
        posted_on: "2026-12-01",
        description: "We build data tools.\n\nRequirements\n\n5+ years of experience with Python\n\nSQL\n\nNice to have\n\nKafka",
        skills: ["Python", "SQL"],
        preferred_skills: ["Kafka"],
        min_years: "5",
      },
    });
  });

  it("names what is missing, and does not hold it", () => {
    const { fields, missing } = read();
    expect(fields).toEqual({ title: "Data Engineer", source_url: url.href });
    expect(missing).toEqual(Object.keys(PART_LABEL).filter((k) => k !== "title"));
  });

  it("finds the posting in a list, a graph or an item list, and with several types", () => {
    for (const data of [[job()], { "@graph": [{ "@type": "WebSite" }, job()] }, { "@type": "ItemList", itemListElement: [{ "@type": "ListItem", item: job() }] }, { "@type": "WebPage", mainEntity: job() }, { ...job(), "@type": ["Thing", "http://schema.org/JobPosting"] }])
      expect(readPosting(script(data), url).fields.title).toBe("Data Engineer");
  });

  it("does not guess an unclear value", () => {
    expect(read({ employmentType: ["FULL_TIME", "CONTRACTOR"] }).missing).toContain("employment_type");
    expect(read({ employmentType: "INTERN" }).missing).toContain("employment_type");
    expect(read({ employmentType: "Contractor" }).fields.employment_type).toBe("contract");
    expect(read({ employmentType: "PART_TIME, INTERN" }).fields.employment_type).toBe("part_time");
    expect(read({ jobLocation: { address: "Dallas" } }).missing).toContain("work_mode");
    expect(read({ datePosted: "last week" }).missing).toContain("posted_on");
    expect(read({ datePosted: "2026-02-31" }).missing).toContain("posted_on");
    expect(read({ identifier: "https://example.com/1" }).missing).toContain("reference_id");
    expect(read({ identifier: 4711 }).fields.reference_id).toBe("4711");
    expect(read({ experienceRequirements: { monthsOfExperience: 30 } }).fields.min_years).toBe("2.5");
  });

  it("joins several places within the limit", () => {
    const at = (addressLocality: string) => ({ "@type": "Place", address: { addressLocality, addressCountry: { name: "US" } } });
    expect(read({ jobLocation: [at("Dallas"), at("Austin"), at("Dallas")] }).fields.location).toBe("Dallas, US; Austin, US");
    const many = read({ jobLocation: Array.from({ length: 40 }, (_, i) => at(`Town ${i}`)) }).fields.location!;
    expect(many).toMatch(/^Town 0, US; .* and \d+ more$/);
    expect(many.length).toBeLessThanOrEqual(120);
  });

  const pay = (currency: string | undefined, value: unknown) => {
    const { pay_note, salary_min, salary_max, salary_unit } = read({ baseSalary: { currency, value } }).fields;
    return [pay_note, salary_min, salary_max, salary_unit];
  };
  it("gives numbers for clear US dollars only, and words for everything else", () => {
    expect(pay("USD", { minValue: "65.50", maxValue: 80, unitText: "HOUR" })).toEqual(["USD 65.5 to 80 per hour", "65.5", "80", "hourly"]);
    expect(pay("USD", { value: 70, unitText: "HOUR" })).toEqual(["USD 70 per hour", "70", "70", "hourly"]);
    expect(pay("USD", { minValue: 90000, unitText: "YEAR" })).toEqual(["USD from 90,000 per year", "90000", undefined, "annual"]);
    expect(pay("EUR", { minValue: 60000, maxValue: 70000, unitText: "YEAR" })).toEqual(["EUR 60,000 to 70,000 per year", undefined, undefined, undefined]);
    expect(pay("INR", { value: "12 lakh", unitText: "YEAR" })[0]).toBe("INR 12 lakh per year");
    for (const [currency, value] of [
      [undefined, { value: 90000, unitText: "YEAR" }], ["USD", { value: 9000, unitText: "MONTH" }], ["USD", 90000], ["USD", { value: 90000, unitText: "HOUR" }],
      ["USD", { value: 90, unitText: "YEAR" }], ["USD", { minValue: 90000, maxValue: 80000, unitText: "YEAR" }],
    ] as const) {
      const [note, ...numbers] = pay(currency, value);
      expect(note).toBeTruthy();
      expect(numbers).toEqual([undefined, undefined, undefined]);
    }
    expect(read({ baseSalary: "$60 - $75 an hour" }).fields).toMatchObject({ pay_note: "$60 - $75 an hour", salary_min: "60", salary_max: "75", salary_unit: "hourly" });
    for (const nothing of [{ value: 0, unitText: "YEAR" }, { minValue: 0, maxValue: 0 }, { value: "competitive" }, { value: -5 }, {}, null]) expect(pay("USD", nothing)[0]).toBeUndefined();
  });

  it("chooses among several jobs only when the address says which", () => {
    const [a, b] = [job({ title: "Job A", identifier: "1" }), job({ title: "Job B", identifier: "4711" })];
    expect(readPosting(script([a, { ...b, identifier: "2" }]), url)).toMatchObject({ found: "several", fields: { source_url: url.href } });
    expect(readPosting(script([a, { ...b, identifier: "2" }]), url).missing).toContain("title");
    expect(readPosting(script(a) + script(b), url).fields.title).toBe("Job B");
    expect(readPosting(script([a, { ...b, identifier: "2", url: "/jobs/4711?lang=en#top" }]), url).fields.title).toBe("Job B");
    expect(readPosting(script([a, { ...b, identifier: "2", url: "https://other.example.org/jobs/4711?lang=en" }]), url).found).toBe("several");
    expect(readPosting(script(a) + script(a), url).fields.title).toBe("Job A");
  });
});

describe("readPosting without JobPosting data", () => {
  it("uses the title and the summary, and does not take the site for the company", () => {
    const html = `<head><title>Ignored</title><meta property='og:title' content="C++ Developer &#8211; R&amp;D > Core"><meta content="Invented Jobs" property="og:site_name"><meta name=description content="Needs C++ and Docker."></head>`;
    const { fields, missing, found } = readPosting(html, url);
    expect(found).toBe("page");
    expect(fields).toEqual({ title: "C++ Developer – R&D > Core", source: "Invented Jobs", source_url: url.href, description: "Needs C++ and Docker.", skills: ["C++", "Docker"] });
    expect(missing).toContain("company_name");
    expect(readPosting("<TITLE>\n Data  Engineer </TITLE><svg><title>Logo</title></svg>", url).fields.title).toBe("Data Engineer");
  });

  it("does not take a login, a block or an error for a job", () => {
    for (const title of ["Sign in", "Log In | Invented Foods", "Sign in to Invented Foods", "Just a moment...", "Attention Required! | Cloudflare", "Access Denied", "404 Not Found", "Page not found", "Error 500", ""])
      expect(readPosting(`<title>${title}</title>`, url), title).toMatchObject({ found: "none", fields: { source_url: url.href } });
    for (const title of ["Login Systems Engineer", "Sign Installer", "Error Analysis Specialist", "Security Check Officer"]) expect(readPosting(`<title>${title}</title>`, url).found, title).toBe("page");
  });

  it("ignores data in comments, templates and ordinary scripts", () => {
    const inner = `<title>No</title>${script(job())}`;
    expect(readPosting(`<!-- ${inner} -->`, url).found).toBe("none");
    expect(readPosting(`<template>${inner}</template>`, url).found).toBe("none");
    expect(readPosting(`<script>var a = '<meta property="og:title" content="No">'</script>`, url).found).toBe("none");
  });
});

describe("readPosting with hostile pages", () => {
  it("turns markup into text", () => {
    const { description } = read({ description: `<p onclick="x()">Hello <b>you</b></p><script>alert(1)</script><style>p{}</style><img src=x onerror=alert(1)><!-- hidden -->a &lt; b &#x41;&#66;&nbsp;&eacute;&bogus; &#0;&#xD800;\u202e\u0000` }).fields;
    expect(description).toBe("Hello you\na < b AB é&bogus; \ufffd");
    expect(read({ description: "&lt;p&gt;One&lt;/p&gt;&lt;ul&gt;&lt;li&gt;R&amp;amp;D&lt;/li&gt;&lt;/ul&gt;" }).fields.description).toBe("One\n\nR&D");
    expect(read({ description: "First\nSecond" }).fields.description).toBe("First\nSecond");
    expect(read({ description: "Safe <script>never closed" }).fields.description).toBe("Safe");
  });

  it("takes links from nowhere but the page's own address", () => {
    const { fields } = read({ url: "javascript:alert(1)", sameAs: "https://evil.example.org" });
    expect(JSON.stringify(fields)).not.toMatch(/javascript|evil/);
    expect(read({}, new URL(`https://example.com/${"a".repeat(600)}`)).fields.source_url).toBeUndefined();
  });

  it("is not confused by names of built-in properties", () => {
    const html = script(`{"@type":"JobPosting","title":"T","__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"employmentType":"constructor","jobLocationType":"__proto__","baseSalary":{"currency":"USD","value":{"value":5,"unitText":"toString"}},"description":"&valueOf; &constructor;"}`);
    const { fields } = readPosting(html, url);
    expect(fields).toEqual({ title: "T", source_url: url.href, pay_note: "USD 5", description: "&valueOf; &constructor;" });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("reads the first 50 blocks of data, and still the title behind them", () => {
    const empty = script("{}");
    expect(readPosting(empty.repeat(49) + script(job()), url).found).toBe("posting");
    expect(readPosting(`${empty.repeat(50)}${script(job())}<title>Behind</title>`, url)).toMatchObject({ found: "page", fields: { title: "Behind" } });
  });

  it("survives broken data and values of the wrong type", () => {
    expect(readPosting(`${script("{ broken")}${script(job())}`, url).fields.title).toBe("Data Engineer");
    expect(readPosting(script(`{"@type":"JobPosting","title":"Line\nbreak"}`), url).fields.title).toBe("Line break");
    for (const wrong of [null, true, 7, "x", [], {}, [[]], [null], { name: {} }, { value: { value: [] } }]) {
      const all = Object.fromEntries(Object.keys(FULL).map((k) => [k, wrong]));
      for (const value of Object.values(read(all).fields).flat()) expect(typeof value).toBe("string");
    }
    for (const top of ["null", "[]", "[null]", "1", '"x"', "", "{}"]) expect(readPosting(script(top), url).found).toBe("none");
  });

  it("always gives values that the job form accepts", () => {
    const long = "Ä😀 <b>x</b> ".repeat(20_000);
    const { fields } = read({ ...FULL, title: long, hiringOrganization: long, identifier: long, jobLocation: long, description: long, baseSalary: long.replace(/x/g, "9") });
    const form = new FormData();
    for (const [key, value] of Object.entries({ work_mode: "", employment_type: "", ...fields })) form.set(key, Array.isArray(value) ? value.join(", ") : value);
    const parsed = parseForm(newJobSchema, form);
    expect(parsed.error).toBeUndefined();
    expect(fields.title!.length).toBeLessThanOrEqual(160);
    expect(fields.reference_id!.length).toBeLessThanOrEqual(120);
    expect(fields.description!.length).toBeLessThanOrEqual(20_000);
    expect(fields.description!.endsWith("…")).toBe(true);
    for (const value of Object.values(fields).flat()) expect(value.isWellFormed()).toBe(true);
  });

  const MB = 1_500_000;
  const fill = (piece: string, before = "", after = "") => before + piece.repeat(Math.ceil(MB / piece.length)) + after;
  const jobText = (piece: string) => script(`{"@type":"JobPosting","title":"T","description":${JSON.stringify(fill(piece))}}`);
  it.each<[string, string]>([
    ["open brackets", fill("<")],
    ["open tags", fill("<meta ")],
    ["open tags with quotes", fill(`<meta content="`)],
    ["tags that never end", fill(`<meta property='og:title' content=x `)],
    ["scripts that never end", fill("<script type=application/ld+json>")],
    ["short scripts", fill("<script></script>")],
    ["empty data", fill(script("{}"))],
    ["broken data", fill(script("{"))],
    ["comments", fill("<!--")],
    ["short comments", fill("<!---->")],
    ["titles", fill("<title>")],
    ["one long attribute", fill("a", "<meta property=og:title content='", "'>")],
    ["attribute signs", fill(`a="b=' `, "<meta ")],
    ["spaces", fill(" ", "<meta property", "=x>")],
    ["ampersands", fill("&", "<title>", "</title>")],
    ["deep lists", script(fill("["))],
    ["deep closed lists", script("[".repeat(MB / 2) + "]".repeat(MB / 2))],
    ["deep objects", script(`${'{"@graph":'.repeat(140_000)}1${"}".repeat(140_000)}`)],
    ["deep values in a posting", script(`{"@type":"JobPosting","title":"T","jobLocation":${"[".repeat(MB / 2)}${"]".repeat(MB / 2)}}`)],
    ["wide lists", script(`[${fill("{},")}1]`)],
    ["many postings", script(`[${fill(`${JSON.stringify(job())},`)}1]`)],
    ["text of brackets", jobText("<")],
    ["text of open tags", jobText("<p ")],
    ["text of scripts", jobText("<script>")],
    ["text of comments", jobText("<!-- ")],
    ["text of entities", jobText("&lt;")],
    ["text of spaces", jobText(" ")],
    ["text of lines", jobText(" \n")],
    ["text of digits", jobText("9")],
    ["text of years", jobText("9 years ")],
    ["text of skills", jobText("go python machine ")],
    ["text of one word", jobText("a")],
  ])("reads 1.5 MB of %s quickly", (_, html) => {
    const start = performance.now();
    readPosting(html, url);
    // Tens of milliseconds here. The limit is wide for slow machines, and far below what a square growth would take.
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
