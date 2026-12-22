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

import { companyFromDomain, isAutomatedAddress, nameFromEmail, parseMailboxes, suggestContacts } from "./gmail-parse";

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
});
