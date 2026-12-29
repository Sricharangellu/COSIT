import { describe, expect, it } from "vitest";
import {
  collectSenders, contactDeduplicator, contactExtractor, findRecruiters, formatPhone, mayOpen, nameNormalizer, senderClassifier, siteOfWebsite,
  type MailMessage, type SavedCompany, type SavedContact,
} from "./recruiters";

// All people, addresses and numbers are invented, except the addresses the owner asked to leave out.
const ME = "me@gmail.com";
type Mail = { from: string; to?: string; subject?: string; text?: string; headers?: Record<string, string> };
let at = 0;
const message = (m: Mail, i: number): MailMessage => ({
  id: `m${i}`,
  internalDate: String(1766300000000 + ++at),
  payload: { headers: Object.entries({ From: m.from, To: m.to ?? ME, Subject: m.subject ?? "Hello", ...m.headers }).map(([name, value]) => ({ name, value })) },
});
function find(mails: Mail[], contacts: SavedContact[] = [], companies: SavedCompany[] = []) {
  const messages = mails.map(message);
  const senders = collectSenders(messages, ME);
  const open = new Set(senders.filter(mayOpen).flatMap((s) => s.readable));
  const texts = new Map(mails.flatMap((m, i) => (m.text !== undefined && open.has(`m${i}`) ? [[`m${i}`, m.text] as const] : [])));
  return findRecruiters(senders, texts, contacts, companies);
}
const one = (m: Mail, companies: SavedCompany[] = []) => find([m], [], companies)[0]!;

const RITA = `Hi,

I have a Data Engineer role with our client Bank of Somewhere in Dallas, TX.
Client: Big Client Solutions Inc

Thanks & Regards,
Rita Verma
Senior Technical Recruiter | Clifyx
Direct: 555-010-7150 | Fax: 555-010-9999
www.clifyx.com

On Mon, Dec 1, 2026 at 9:00 AM Me <me@gmail.com> wrote:
> Me Myself
> Account Manager, Other Company LLC`;

describe("who is suggested", () => {
  it.each([
    ["copilot@optimhire.ai", "known_sender"],
    ["welcome@supabase.com", "known_sender"],
    ["Ant W <ant.wilson@supabase.com>", "known_sender"],
    ["No Reply <no-reply@board.com>", "address"],
  ])("leaves out %s", (from, exclusion) => {
    expect(one({ from, subject: "New role for you", text: RITA })).toMatchObject({ kind: "automated", exclusion, name: null, company: null });
  });

  it("does not judge a company by one automated sender", () => {
    const text = "Hi,\nThanks,\nJane Roe\nTechnical Recruiter\nSupabase";
    expect(one({ from: "Jane Roe <jane.roe@supabase.com>", subject: "Engineer role", text })).toMatchObject({ kind: "recruiter", exclusion: null, name: "Jane Roe", company: "Supabase" });
  });

  it("recognizes programs by headers, subject and content", () => {
    expect(one({ from: "Bo <bo@tool.com>", headers: { "Auto-Submitted": "auto-generated" } })).toMatchObject({ kind: "automated", exclusion: "auto_submitted" });
    expect(one({ from: "Bo <bo@tool.com>", headers: { "List-Unsubscribe": "<mailto:x>" } })).toMatchObject({ kind: "automated", exclusion: "bulk" });
    expect(one({ from: "Bo <bo@tool.com>", headers: { Precedence: "bulk" } })).toMatchObject({ kind: "automated", exclusion: "bulk" });
    expect(one({ from: "Bo <bo@tool.com>", subject: "Your project Alpha has been paused" })).toMatchObject({ kind: "transactional", exclusion: "transactional" });
    expect(one({ from: "Bo <bo@tool.com>", text: "Hello\nThis is an automated message. Please do not reply to this email." })).toMatchObject({ kind: "automated", exclusion: "content" });
  });

  it("keeps a person who also sent one of those, and one the user wrote to", () => {
    const list = find([
      { from: "Bo <bo@tool.com>", subject: "Your account was updated" }, { from: "Bo <bo@tool.com>", subject: "Coffee?" },
      { from: "Al <al@tool.com>", headers: { "List-Unsubscribe": "<x>" } }, { from: ME, to: "al@tool.com" },
    ]);
    expect(list.map((s) => [s.email, s.exclusion])).toEqual([["al@tool.com", null], ["bo@tool.com", null]]);
  });

  it("keeps a recruiter who writes through a mailing tool, but not a job alert", () => {
    const headers = { "List-Unsubscribe": "<mailto:x>" };
    expect(one({ from: "Rita Verma <rita@clifyx.com>", subject: "Data role", text: RITA, headers })).toMatchObject({ kind: "recruiter", exclusion: null });
    expect(one({ from: "Phil <phil@board.com>", subject: "50 new jobs", text: "50 new jobs for you\nUnsubscribe", headers })).toMatchObject({ exclusion: "bulk" });
  });

  it("leaves out Google Voice, keeps the number, and never says Google", () => {
    for (const from of ['"(555) 010-7150" <1555.15550107150.abc@txt.voice.google.com>', "<1555.15550107150.abc@txt.voice.google.com>"])
      expect(one({ from, subject: "New text message" })).toMatchObject({ kind: "google_voice", exclusion: "google_voice", name: null, company: null, title: null, phone: "(555) 010-7150" });
  });

  it.each([["Rita Verma <rita@clifyx.com>", "Clifyx"], ["Omar Diaz <omar@genesis10.com>", "Genesis10"]])("keeps %s, with and without a signature", (from, company) => {
    expect(one({ from, subject: "Hello" })).toMatchObject({ exclusion: null, company, companySource: "known_domain" });
    const name = from.split(" <")[0]!;
    expect(one({ from, subject: "Hello", text: `Hi\nRegards\n${name}\nTechnical Recruiter\n${company}` })).toMatchObject({ kind: "recruiter", exclusion: null, name, company, companySource: "signature" });
  });

  it("does not call a stranger a recruiter", () => {
    expect(one({ from: "Sam Lee <sam@shop.com>", subject: "Hello" }).kind).toBe("unknown");
    expect(one({ from: "Sam Lee <sam@shop.com>", subject: "Java role" }).kind).toBe("potential");
    expect(one({ from: "Sammie Recruiter <s@shop.com>", subject: "Hello" })).toMatchObject({ kind: "potential", name: "Sammie", title: "Recruiter", titleSource: "sender_name" });
  });

  it("opens no email of a private person that is not about a job, and none of a program", () => {
    const opened = (m: Mail) => collectSenders([message(m, 0)], ME).filter(mayOpen).length;
    expect(opened({ from: "Mum <mum@gmail.com>", subject: "Dinner" })).toBe(0);
    expect(opened({ from: "Rec <rec@gmail.com>", subject: "Java role" })).toBe(1);
    expect(opened({ from: "Rec <rec@acme.com>", subject: "Hi" })).toBe(1);
    expect(opened({ from: "x <no-reply@acme.com>", subject: "Java role" })).toBe(0);
    expect(opened({ from: ME, to: "rec@acme.com", subject: "Java role" })).toBe(0);
  });

  it("puts recruiters first, then those the user wrote to", () => {
    const list = find([
      { from: "Una K <una@a.com>" }, { from: "Pat K <pat@b.com>", subject: "Role" }, { from: "Pia K <pia@c.com>", subject: "Role" }, { from: ME, to: "pia@c.com" },
      { from: "Rita Verma <rita@clifyx.com>", subject: "Role", text: RITA },
    ]);
    expect(list.map((s) => s.email)).toEqual(["rita@clifyx.com", "pia@c.com", "pat@b.com", "una@a.com"]);
    expect(list[0]!.confidence).toBeGreaterThan(list[1]!.confidence);
  });
});

describe("names", () => {
  it.each([
    ["Harshit Singh_JAN2021", "Harshit Singh"],
    ["santoshkumar Singh", "Santoshkumar Singh"],
    ["Arvind jaiswal", "Arvind Jaiswal"],
    ["PRIYA NAIR", "Priya Nair"],
    ["Ludwig van der Berg", "Ludwig van der Berg"],
    ["Minh le", "Minh Le"],
    ["Jean-Luc O'Neil McDonald", "Jean-Luc O'Neil McDonald"],
    ["J.R. Smith", "J.R. Smith"],
    ["", ""],
  ])("%j becomes %j", (raw, name) => expect(nameNormalizer(raw)).toBe(name));

  it.each([
    ["Priya Nair - Senior Technical Recruiter", "Priya Nair", "Senior Technical Recruiter"],
    ["Omar Diaz | Account Manager", "Omar Diaz", "Account Manager"],
    ["Rita (US IT Recruiter)", "Rita", "US IT Recruiter"],
    ["Ana Lima Talent Acquisition", "Ana Lima", "Talent Acquisition"],
    ["Senior Technical Recruiter", "Senior Technical Recruiter", null],
    ["Ana Partner", "Ana Partner", null],
  ])("%j is %j and %j", (sender, name, title) => {
    expect(one({ from: `"${sender}" <x@shop.com>`, subject: "Role" })).toMatchObject({ name, title });
  });

  it("prefers the fuller name of a signature, and only the sender's", () => {
    const signed = (from: string, text: string) => one({ from, subject: "Role", text }).name;
    expect(signed("Sammie <sammie@shop.com>", "Hi\nRegards,\nSammie Jones\nRecruiter")).toBe("Sammie Jones");
    expect(signed("Sammie Jones <sammie@shop.com>", "Hi\nThanks\nSammie")).toBe("Sammie Jones");
    expect(signed("Sammie Jones <sammie@shop.com>", "Hi Peter Miller\nPlease call Peter Miller\nThanks")).toBe("Sammie Jones");
  });
});

describe("what a signature says", () => {
  const rita = { email: "rita@clifyx.com", senderName: "Rita Verma" };

  it("reads name, title, company and phone, not the client, the fax or the quoted email", () => {
    expect(contactExtractor(RITA, rita)).toEqual({
      name: "Rita Verma", title: "Senior Technical Recruiter", titleSource: "signature", company: "Clifyx", companySource: "signature", phone: "(555) 010-7150", automated: false,
    });
  });

  it.each([
    ["sam@qualis1inc.com", "Qualis1 Inc."],
    ["sam@ssipeople.com", "SSI People"],
    ["sam@quantomtech.com", "Quantom Tech"],
    ["sam@tcs.com", "Tata Consultancy Services"],
    ["sam@gmail.com", "Bright Staffing LLC"],
  ])("takes the company of %s from the signature: %s", (email, company) => {
    const text = `Regards,\nSam Lee\nTalent Acquisition Specialist\n${company}\n12 Main Street, Dallas TX`;
    expect(contactExtractor(text, { email, senderName: "Sam Lee" })).toMatchObject({ company, companySource: "signature", title: "Talent Acquisition Specialist" });
  });

  it("reads an introduction, but not the client in it", () => {
    const text = (t: string) => contactExtractor(t, { email: "sam@ssipeople.com", senderName: "Sam" });
    expect(text("Hello, I am Sam, a Technical Recruiter with SSI People. Our client is Acme Inc.")).toMatchObject({ title: "Technical Recruiter", titleSource: "text", company: "SSI People", companySource: "text" });
    expect(text("I am looking for a developer for Acme Corp, our client in Dallas.").title).toBeNull();
    expect(text("Hello from Dallas. Our client Acme Corp needs you.").company).toBeNull();
  });

  it.each(["Technical Recruiter", "Senior Technical Recruiter", "Talent Acquisition Specialist", "Recruitment Consultant", "HR Manager"])("knows the title %s", (title) => {
    expect(contactExtractor(`Thanks\nSam Lee\n${title}`, { email: "sam@x.com", senderName: "Sam Lee" }).title).toBe(title);
  });

  it("invents nothing", () => {
    expect(one({ from: "Sam Lee <sam@quantomtech.com>", subject: "Role", text: "Can we talk tomorrow?" })).toMatchObject({ name: "Sam Lee", title: null, titleSource: null, company: null, companySource: null, phone: null });
    expect(one({ from: "Sam Lee <sam@quantomtech.com>", subject: "Role", text: "" })).toMatchObject({ title: null, company: null });
  });

  it.each([
    ["555.010.7150", "(555) 010-7150"], ["+1 (555) 010-7150", "(555) 010-7150"], ["1-555-010-7150", "(555) 010-7150"], ["+91 98765 43210", "+919876543210"],
    ["2026-12-29 10", null], ["12345", null],
  ])("writes the number %s as %s", (raw, phone) => expect(formatPhone(raw)).toBe(phone));
});

describe("companies", () => {
  it("uses a saved company with the same website when the emails say nothing", () => {
    const saved = [
      { name: "SSi People, LLC", website: "https://www.ssipeople.com/careers" }, { name: "Bob's shop", website: "https://comcast.net" },
      { name: "Elsewhere", website: "https://www.linkedin.com/company/x" }, { name: "None", website: null }, { name: "Broken", website: "none" },
    ];
    expect(one({ from: "Rita <rita@hr.ssipeople.com>" }, saved)).toMatchObject({ company: "SSi People, LLC", companySource: "saved_company" });
    for (const from of ["Bob <bob@comcast.net>", "Lin <lin@linkedin.com>"]) expect(one({ from }, saved).company).toBeNull();
    expect(siteOfWebsite("https://gmail.com")).toBeNull();
  });
});

describe("duplicates", () => {
  it("joins two addresses of one person and keeps what each says", () => {
    const list = find([
      { from: "Rita Verma <rita@clifyx.com>", subject: "Role", text: RITA },
      { from: "Rita Verma <rverma@clifyx.com>", subject: "Role", text: "Hi" },
      { from: "Rita Verma <rita@other.com>", subject: "Role", text: "Hi" },
    ]);
    expect(list.map((s) => [s.email, s.exclusion])).toEqual([["rita@clifyx.com", null], ["rita@other.com", null], ["rverma@clifyx.com", "duplicate"]].sort((a, b) => list.findIndex((s) => s.email === a[0]) - list.findIndex((s) => s.email === b[0])));
  });

  it("leaves out contacts by address, and by name with the same company or phone", () => {
    const contact = (over: Partial<SavedContact>): SavedContact => ({ email: null, full_name: "Rita Verma", phone: null, ...over });
    const mail = { from: "Rita Verma <rita@clifyx.com>", subject: "Role", text: RITA };
    expect(find([mail], [contact({ email: " RITA@clifyx.com" })])).toEqual([]);
    expect(find([mail], [contact({ email: "r.verma@clifyx.com" })])[0]!.exclusion).toBe("contact");
    expect(find([mail], [contact({ phone: "+1 555 010 7150" })])[0]!.exclusion).toBe("contact");
    expect(find([mail], [contact({})])[0]!.exclusion).toBeNull();
    expect(contactDeduplicator([], [])).toEqual([]);
  });
});

it("never passes on the text of an email", () => {
  const secret = "MARKER-7781";
  const list = find([{ from: "Rita Verma <rita@clifyx.com>", subject: "Role", text: `${secret} hello\n${RITA}\n${secret}` }]);
  expect(list[0]!.kind).toBe("recruiter");
  expect(JSON.stringify(list)).not.toContain(secret);
});

it("stays fast with hostile senders, subjects and texts", () => {
  const long = [" ", "a ", "Senior ", "Aa.", "- ", "Aa Bb, ", "1 ", "555-010-", "your the ", "I am ", "I am a the ", "\n", "Thanks\n", "| ", "_1"];
  const started = performance.now();
  for (const piece of long) {
    const bad = piece.repeat(50_000);
    expect(contactExtractor(bad, { email: "a@b.com", senderName: bad.slice(0, 200) })).toBeTruthy();
    one({ from: `${bad}<x@y.com>`, subject: bad, text: bad });
  }
  expect(performance.now() - started).toBeLessThan(5000);
});

it("decides the same without a text as the first look does", () => {
  const s = collectSenders([message({ from: "Rita <rita@clifyx.com>", subject: "Data role" }, 0)], ME)[0]!;
  expect(senderClassifier(s, null)).toEqual({ kind: "potential", exclusion: null });
});
