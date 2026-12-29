import { describe, expect, it } from "vitest";
import { buildQuery, chunk, extractAddresses, messageToActivity, type ContactEmail } from "./gmail-parse";

const jane: ContactEmail = { id: "c1", email: "jane@vendor.com", company_id: "co1", full_name: "Jane Doe" };
const contacts = new Map([["jane@vendor.com", jane]]);
const msg = (from: string, to: string, subject = "Java role at ABC") => ({
  id: "m1",
  threadId: "t1",
  internalDate: "1766300000000",
  payload: { headers: [
    { name: "From", value: from },
    { name: "To", value: to },
    { name: "Subject", value: subject },
  ] },
});

describe("extractAddresses", () => {
  it("parses display names and lists, lower-cased and unique", () => {
    expect(extractAddresses('"Jane Doe" <Jane@Vendor.com>, bob@x.io, jane@vendor.com')).toEqual(["jane@vendor.com", "bob@x.io"]);
    expect(extractAddresses(undefined)).toEqual([]);
  });
});

describe("buildQuery", () => {
  it("matches from/to/cc and adds an after: bound", () => {
    expect(buildQuery(["a@x.com", "b@y.com"], 1700000000.7)).toBe(
      "{from:(a@x.com OR b@y.com) to:(a@x.com OR b@y.com) cc:(a@x.com OR b@y.com)} after:1700000000",
    );
  });
  it("strips characters that could change the query", () => {
    expect(buildQuery(["a@x.com) OR (b"])).not.toContain(") OR (");
  });
});

describe("chunk", () => {
  it("splits into groups", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

describe("messageToActivity", () => {
  it("logs an incoming email against the sender contact", () => {
    const a = messageToActivity(msg("Jane Doe <jane@vendor.com>", "me@gmail.com"), "me@gmail.com", contacts);
    expect(a).toMatchObject({
      kind: "email",
      summary: "Email from Jane Doe: Java role at ABC",
      contact_id: "c1",
      company_id: "co1",
      external_id: "gmail:m1",
    });
    expect(a?.link_url).toContain("#all/t1");
  });
  it("logs an outgoing email against the recipient contact", () => {
    const a = messageToActivity(msg("Me <ME@gmail.com>", "jane@vendor.com", ""), "me@gmail.com", contacts);
    expect(a?.summary).toBe("Email to Jane Doe: (no subject)");
  });
  it("ignores emails with no saved contact", () => {
    expect(messageToActivity(msg("x@spam.com", "me@gmail.com"), "me@gmail.com", contacts)).toBeNull();
  });
});

import { companyFromDomain, isAutomatedAddress, nameFromEmail, parseMailboxes, splitName, suggestContacts } from "./gmail-parse";

describe("contact suggestions", () => {
  const h = (headers: Record<string, string>, ms = 1766300000000) => ({
    internalDate: String(ms),
    payload: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })) },
  });

  it("parses mailboxes with quoted names containing commas", () => {
    expect(parseMailboxes('"Doe, Jane" <Jane@Acme.com>, bob@x.io, Sam Lee <sam@y.co>')).toEqual([
      { name: "Doe, Jane", email: "jane@acme.com" },
      { name: "", email: "bob@x.io" },
      { name: "Sam Lee", email: "sam@y.co" },
    ]);
  });

  it("guesses companies and names", () => {
    expect(companyFromDomain("a@acme-staffing.com")).toBe("Acme Staffing");
    expect(companyFromDomain("a@mail.tek-systems.co.uk")).toBe("Tek Systems");
    expect(companyFromDomain("a@gmail.com")).toBeNull();
    expect(nameFromEmail("jane.doe22@x.com")).toBe("Jane Doe");
  });

  it("flags automated senders", () => {
    expect(isAutomatedAddress("no-reply@linkedin.com")).toBe(true);
    expect(isAutomatedAddress("notifications@github.com")).toBe(true);
    expect(isAutomatedAddress("drive-shares-dm-noreply@google.com")).toBe(true);
    expect(isAutomatedAddress("security@account.meta.com")).toBe(true);
    expect(isAutomatedAddress("jane@acme.com")).toBe(false);
    expect(isAutomatedAddress("raj.k@mail-tek.com")).toBe(false);
  });

  it("ranks real correspondents, skipping self, saved contacts, bulk and automated mail", () => {
    const msgs = [
      h({ From: "Jane Doe <jane@acme.com>", To: "me@gmail.com", Subject: "Java role" }),
      h({ From: "me@gmail.com", To: "jane@acme.com", Subject: "Re: Java role" }, 1766400000000),
      h({ From: "Bob <bob@vendor.io>", To: "me@gmail.com", Subject: "Hi" }),
      h({ From: "Jobs <jobs@board.com>", To: "me@gmail.com", Subject: "50 new jobs", "List-Unsubscribe": "<mailto:x>" }),
      h({ From: "no-reply@linkedin.com", To: "me@gmail.com", Subject: "x" }),
      h({ From: "Saved <saved@x.com>", To: "me@gmail.com", Subject: "x" }),
    ];
    const s = suggestContacts(msgs, "Me@gmail.com", new Set(["saved@x.com"]));
    expect(s.map((x) => x.email)).toEqual(["jane@acme.com", "bob@vendor.io"]);
    expect(s[0]).toMatchObject({ name: "Jane Doe", company: "Acme", count: 2, youReplied: true, lastSubject: "Re: Java role" });
  });

  it("leaves out assistants, welcome emails, services nobody wrote to and texts through Google Voice", () => {
    const msgs = [
      h({ From: "Copilot <copilot@jobtool.ai>", To: "me@gmail.com", Subject: "Your matches" }),
      h({ From: "Welcome <welcome@service.com>", To: "me@gmail.com", Subject: "Hello" }),
      h({ From: "Ant W <ant.w@supabase.com>", To: "me@gmail.com", Subject: "Your project was paused" }),
      h({ From: '"(555) 010-7150" <1555.1724.abc@txt.voice.google.com>', To: "me@gmail.com", Subject: "New text message" }),
      h({ From: "me@gmail.com", To: "Sam <sam@supabase.com>", Subject: "Question" }),
      h({ From: "Rita <rita@clifyx.com>", To: "me@gmail.com", Subject: "Data engineer" }),
      h({ From: "Omar <omar@genesis10.com>", To: "me@gmail.com", Subject: "BI role" }),
    ];
    const s = suggestContacts(msgs, "me@gmail.com", new Set());
    expect(s.map((x) => x.email).sort()).toEqual(["omar@genesis10.com", "rita@clifyx.com", "sam@supabase.com"]);
    expect(s.map((x) => x.company).sort()).toEqual(["Clifyx", "Genesis10", "Supabase"]);
  });

  it.each([
    ["Harshit Singh_JAN2021", "Harshit Singh", null],
    ["santoshkumar Singh", "Santoshkumar Singh", null],
    ["Arvind jaiswal", "Arvind Jaiswal", null],
    ["Sammie Recruiter", "Sammie", "Recruiter"],
    ["Priya Nair - Senior Technical Recruiter", "Priya Nair", "Senior Technical Recruiter"],
    ["Omar Diaz | Account Manager", "Omar Diaz", "Account Manager"],
    ["Rita (US IT Recruiter)", "Rita", "US IT Recruiter"],
    ["Ludwig van der Berg", "Ludwig van der Berg", null],
    ["Jean-Luc O'Neil McDonald", "Jean-Luc O'Neil McDonald", null],
    ["Recruiter", "Recruiter", null],
    ["IT Recruiter", "IT Recruiter", null],
    ["Senior Technical Recruiter", "Senior Technical Recruiter", null],
    ["Minh le", "Minh Le", null],
    ["", "", null],
  ])("splits the sender's name %j into name and title", (from, name, title) => {
    expect(splitName(from)).toEqual({ name, title });
  });

  it.each([
    ["qualis1inc.com", "Qualis1 Inc"],
    ["ssipeople.com", "SSI People"],
    ["quantomtech.com", "Quantom Tech"],
    ["acmeinfotech.com", "Acme Infotech"],
    ["brightstaffingsolutions.com", "Bright Staffing Solutions"],
    ["us.ibm.com", "Ibm"],
    ["clifyx.com", "Clifyx"],
    ["genesis10.com", "Genesis10"],
    ["biotech.com", "Biotech"],
    ["zinc.com", "Zinc"],
    ["solutions.com", "Solutions"],
  ])("reads the company name in %s", (domain, company) => {
    expect(companyFromDomain(`a@${domain}`)).toBe(company);
  });

  it("uses the name of a saved company with the same website", () => {
    const msgs = [h({ From: "Rita <rita@hr.ssipeople.com>", To: "me@gmail.com", Subject: "Role" }), h({ From: "Al <al@gmail.com>", To: "me@gmail.com", Subject: "Hi" }),
      h({ From: "Bob <bob@comcast.net>", To: "me@gmail.com", Subject: "Hi" }), h({ From: "Lin <lin@linkedin.com>", To: "me@gmail.com", Subject: "Hi" })];
    const saved = [
      { name: "SSi People, LLC", website: "https://www.ssipeople.com/careers" },
      { name: "Al's page", website: "https://gmail.com" },
      { name: "Bob's shop", website: "https://comcast.net" },
      { name: "Page elsewhere", website: "https://www.linkedin.com/company/x" },
      { name: "No page", website: null },
      { name: "Not an address", website: "none" },
    ];
    const s = suggestContacts(msgs, "me@gmail.com", new Set(), saved);
    expect(s.find((x) => x.email.startsWith("rita"))?.company).toBe("SSi People, LLC");
    for (const who of ["al@", "bob@"]) expect(s.find((x) => x.email.startsWith(who))?.company).toBeNull();
    expect(s.find((x) => x.email.startsWith("lin@"))?.company).toBe("Linkedin");
  });

  it("keeps a person at GitHub or Vercel who wrote first", () => {
    const msgs = ["github.com", "vercel.com"].map((d) => h({ From: `Jane <jane@${d}>`, To: "me@gmail.com", Subject: "Role" }));
    expect(suggestContacts(msgs, "me@gmail.com", new Set())).toHaveLength(2);
  });

  it("stays fast with very long senders, and still lists the others", () => {
    const long = [
      `A${" ".repeat(50_000)}B`,
      `${"a ".repeat(50_000)}<x`,
      `${"senior ".repeat(20_000)}<s@long.com>`,
      `L <a@${"inc".repeat(30_000)}.com>`,
    ];
    const started = performance.now();
    const s = suggestContacts([...long, "Rita <rita@clifyx.com>"].map((From) => h({ From, To: "me@gmail.com" })), "me@gmail.com", new Set());
    expect(s.map((x) => x.email)).toContain("rita@clifyx.com");
    expect(performance.now() - started).toBeLessThan(1500);
  });
});
