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

import { isAutomatedAddress, nameFromEmail, parseMailboxes, siteOf, textOf } from "./gmail-parse";

describe("addresses", () => {
  it("parses mailboxes with quoted names containing commas", () => {
    expect(parseMailboxes('"Doe, Jane" <Jane@Acme.com>, bob@x.io, Sam Lee <sam@y.co>')).toEqual([
      { name: "Doe, Jane", email: "jane@acme.com" },
      { name: "", email: "bob@x.io" },
      { name: "Sam Lee", email: "sam@y.co" },
    ]);
  });

  it("finds the website and a name", () => {
    expect(siteOf("mail.tek-systems.co.uk")).toBe("tek-systems.co.uk");
    expect(siteOf("us.ibm.com")).toBe("ibm.com");
    expect(nameFromEmail("jane.doe22@x.com")).toBe("Jane Doe");
  });

  it("flags automated senders", () => {
    for (const a of ["no-reply@linkedin.com", "notifications@github.com", "drive-shares-dm-noreply@google.com", "security@account.meta.com", "welcome@service.com", "copilot@jobtool.ai"])
      expect(isAutomatedAddress(a)).toBe(true);
    for (const a of ["jane@acme.com", "raj.k@mail-tek.com"]) expect(isAutomatedAddress(a)).toBe(false);
  });
});

describe("textOf", () => {
  const part = (mimeType: string, text: string, filename = "") => ({ mimeType, filename, body: { data: Buffer.from(text).toString("base64url") } });

  it("prefers the plain text, wherever it is, and skips attachments", () => {
    const payload = { mimeType: "multipart/mixed", parts: [{ mimeType: "multipart/alternative", parts: [part("text/plain", "Hello Zoë"), part("text/html", "<b>no</b>")] }, part("text/plain", "resume", "resume.txt")] };
    expect(textOf(payload)).toBe("Hello Zoë");
  });

  it("reads HTML line by line, without styles and tags, and keeps what follows a header", () => {
    const html = "<head><style>p{}</style></head><body><header>Hi</header><p>Priya&nbsp;Nair<br>Recruiter &amp; Lead</p><style>x</style><table><tr><td>Acme</td><td>(555) 010-7150</td></tr></table></body>";
    expect(textOf(part("text/html", html)).split("\n").map((l) => l.trim()).filter(Boolean)).toEqual(["HiPriya Nair", "Recruiter & Lead", "Acme", "(555) 010-7150"]);
  });

  it("answers with nothing for an empty or strange email", () => {
    expect(textOf(undefined)).toBe("");
    expect(textOf({ mimeType: "image/png" })).toBe("");
  });

  it("stays fast with hostile HTML", () => {
    const started = performance.now();
    for (const piece of ["<", "<style", "<style>", "&#", "<br ", "</head>"]) textOf(part("text/html", piece.repeat(40_000)));
    expect(performance.now() - started).toBeLessThan(1500);
  });
});
