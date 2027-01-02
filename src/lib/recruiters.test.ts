import { describe, expect, it } from "vitest";
import {
  collectSenders, contactDeduplicator, contactExtractor, findRecruiters, formatPhone, mayOpen, mergeChecks, nameNormalizer, senderClassifier, siteOfWebsite,
  type MailMessage, type SavedCompany, type SavedContact, type Suggestion,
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
    const text = "Regards\nEva Long\nAccount Manager\nShop Inc";
    expect(one({ from: "Eva Long <eva@shop.com>", subject: "Contract renewal", text })).toMatchObject({ kind: "potential", title: "Account Manager" });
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

  it.each([
    ["Priya Nair <priya.nair@acme.com>", "Hi Ann,\nPlease share your resume.\n\nWarm Regards,\nPriya Nair | Sr. Technical Recruiter\nAcme Inc\nDesk: 555-010-7150 Ext: 204 | priya.nair@acme.com\n12 Main Street, Dallas, TX 75001", ["Priya Nair", "Sr. Technical Recruiter", "Acme Inc", "(555) 010-7150"]],
    ["RAVI TEJA <raviteja@bright.com>", "Thanks and Regards,\nRavi Teja\nUS IT Recruiter\nBright Solutions LLC\nM: +1 (555) 010-7150\nJob Description:\nWork with Infosys Technologies", ["Ravi Teja", "US IT Recruiter", "Bright Solutions LLC", "(555) 010-7150"]],
    ["Dan Cole <dcole@genesis10.com>", "Sounds good.\nDan\n\nDan Cole\nAccount Manager\nGenesis10\n(555) 010-7150\nSent from my iPhone", ["Dan Cole", "Account Manager", "Genesis10", "(555) 010-7150"]],
    ["Dan Cole <dcole@genesis10.com>", "Sounds good.\nSent from my iPhone", [null, null, null, null]],
  ])("reads the usual signatures: %s", (from, text, [name, title, company, phone]) => {
    const [, senderName, email] = /^(.*) <(.*)>$/.exec(from)!;
    expect(contactExtractor(text!, { email: email!, senderName: senderName! })).toMatchObject({ name, title, company, phone });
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

describe("what is not a detail of the sender", () => {
  const read = (sender: string, text: string, email = "x@acme-group.com") => contactExtractor(text, { email, senderName: sender });
  const NOTHING = { name: null, title: null, company: null, phone: null };

  it.each([
    ["Sandeep Kumar", "Diabetes and heart disease"], ["Sandeep Kumar", "Java and Spring Boot"], ["Matthew Reed", "The divorce papers"], ["Matthew Reed", "The Divorce Papers"],
    ["Raj Patel", "Raj here\nWe need medical services\nMy doctor is 555-010-7150"], ["Raj Patel", "Thanks\nCall my doctor: 555-010-7150\nFamily Medical Services"],
    ["Raj Patel", "Raj Divorce Papers"],
  ])("nothing private from %s: %j", (sender, text) => expect(read(sender, text)).toMatchObject(NOTHING));

  it("a company that begins like the name", () => {
    expect(read("Sai Kumar", "Regards,\nSai Kumar\nTechnical Recruiter\nSai Technologies")).toMatchObject({ name: "Sai Kumar", title: "Technical Recruiter", company: "Sai Technologies" });
  });

  it.each([
    "This is a 12 month contract with Cognizant Technologies.\nThanks,\nRaj Patel\nTechnical Recruiter",
    "I am Raj, a recruiter hiring for a project with Cognizant Technologies.\nThanks,\nRaj Patel\nTechnical Recruiter",
    "Thanks,\nRaj Patel\nTechnical Recruiter\nEnd customer is Infosys Technologies",
    "Thanks,\nRaj Patel\nTechnical Recruiter\nClient is Wells Fargo Services",
    "Thanks,\nRaj Patel\nTechnical Recruiter\nImplementation partner: Infosys Technologies",
    "Thanks,\nRaj Patel\nTechnical Recruiter\n555-010-7150\nJob Description:\nWork with\nInfosys Technologies",
    "Thanks,\nRaj Patel\nTechnical Recruiter\n555-010-7150\nRole: Developer\nInfosys Technologies",
  ])("the client: %j", (text) => expect(read("Raj Patel", text)).toMatchObject({ name: "Raj Patel", title: "Technical Recruiter", company: null }));

  it.each([
    "Not for me.\n\nFrom: Rita Verma\nSent: Monday, December 28, 2026 9:00 AM\nTo: Bob Stone\nSubject: Role\n\nThanks\nBob Stone\nTechnical Recruiter\n555-010-7150",
    "From: Rita Verma <rita@clifyx.com>\nThanks\nBob Stone\nTechnical Recruiter\n555-010-7150",
    "Not for me.\nOn Mon, Dec 28, 2026 at 9:00 AM Rita Verma\n<rita@clifyx.com> wrote:\nThanks\nBob Stone\nTechnical Recruiter\n555-010-7150",
    "Not for me.\nSent from my iPhone\n> Thanks\n> Bob Stone\n> Technical Recruiter",
  ])("a quoted email: %j", (text) => expect(read("Bob Stone", text)).toMatchObject(NOTHING));

  it("an address next to the company", () => {
    expect(read("Sam Lee", "Regards\nSam Lee\nRecruiter\nSSI People 12 Main Street Dallas", "sam@ssipeople.com").company).toBe("SSI People");
    expect(read("Sam Lee", "Regards\nSam Lee\nRecruiter\nSSI People, 12 Main Street, Dallas", "sam@ssipeople.com").company).toBe("SSI People");
  });

  it.each([
    "I'm Raj, recruiting a Java developer at Cognizant Technologies", "My name is Raj and I am working with Infosys Technologies to fill a Java seat",
    "This is Raj reaching out on behalf of Wipro Technologies", "This is Raj reaching out from Dallas for Wipro Technologies",
  ])("the client in an introduction: %s", (intro) => expect(read("Raj Patel", `${intro}.\nThanks,\nRaj Patel\nTechnical Recruiter`)).toMatchObject({ title: "Technical Recruiter", company: null }));

  it("the client below the title", () => {
    expect(read("Raj Patel", "Thanks,\nRaj Patel\nTechnical Recruiter\nHiring for Infosys Technologies").company).toBeNull();
  });

  it.each(["Raj from Zenith Global Inc", "Raj Patel, a Technical Recruiter with Zenith Global Inc", "Raj, Technical Recruiter at Zenith Global Inc"])("but the own company is one: This is %s", (intro) => {
    expect(read("Raj Patel", `Hi, this is ${intro}.`)).toMatchObject({ company: "Zenith Global Inc", companySource: "text" });
  });

  it.each([
    ["Priya Nair - SSI People", "priya@ssipeople.com", "SSI People"], ["Priya Nair (ABC Staff)", "priya@abcstaff.com", "ABC Staff"], ["Priya Nair | Zenith Global Inc", "priya@zgi.com", "Zenith Global Inc"],
    ["Nair, Priya", "priya@ssipeople.com", "SSI People"], ["Priya Nair at SSI People", "p@ssipeople.com", "SSI People"],
  ])("a company in the sender's name: %s", (sender, email, company) => {
    const text = `Role for you\nRegards,\nPriya Nair\nTechnical Recruiter\n${company}`;
    expect(one({ from: `"${sender}" <${email}>`, subject: "Role", text })).toMatchObject({ kind: "recruiter", name: "Priya Nair", title: "Technical Recruiter", company });
  });

  it.each([
    ["SSI People - Priya Nair", "priya@ssipeople.com", "Priya Nair", "SSI People"], ["Raj Patel ABC Staff", "raj@abcstaff.com", "Raj Patel", "ABC Staff"],
    ["Raj Patel, ABC Staff", "raj@abcstaff.com", "Raj Patel", "ABC Staff"], ["Clifyx Recruiting", "rita@clifyx.com", "Rita Verma", "Clifyx"], ["SSI People", "priya@ssipeople.com", "Priya Nair", "SSI People"],
    ["Technical Recruiter - Rita Verma", "rv@clifyx.com", "Rita Verma", "Clifyx"], ["John Smith", "john@smith.com", "John Smith", "Smith Inc"], ["John Smith", "john@johnsmith.com", "John Smith", "Bright Staffing LLC"],
    ["Staffing Team", "team7@clifyx.com", null, "Clifyx"],
  ])("keeps %s, who writes through a mailing tool", (sender, email, name, company) => {
    const text = `Role for you\nRegards,\n${name ?? "Rita Verma"}\nTechnical Recruiter\n${company}\n555-010-7150`;
    const s = one({ from: `"${sender}" <${email}>`, subject: "Role", text, headers: { "List-Unsubscribe": "<mailto:x>" } });
    expect(s).toMatchObject({ kind: "recruiter", exclusion: null, title: "Technical Recruiter", company, phone: "(555) 010-7150", ...(name ? { name } : {}) });
  });

  it.each([
    ["SSI People - Priya Nair", "priya@ssipeople.com", "Priya Nair"], ["Raj Patel, ABC Staff", "raj@abcstaff.com", "Raj Patel"], ["Clifyx Recruiting", "rita@clifyx.com", "Rita"],
    ["Technical Recruiter - Rita Verma", "rv@clifyx.com", "Rita Verma"], ["Verma, Rita", "rv@clifyx.com", "Verma, Rita"], ["John Smith", "john@smith.com", "John Smith"], ["Mary Ann Smith", "m@smithtech.com", "Mary Ann Smith"],
  ])("without a signature, %s is %s", (sender, email, name) => expect(one({ from: `"${sender}" <${email}>`, subject: "Role" }).name).toBe(name));

  it.each([
    ["Raj Patel (Zenith Global)", "raj@zgi.com", "Zenith Global"], ["Raj Patel - Zenith Technologies", "raj@zenithtek.com", "Zenith Technologies"], ["Raj Patel | Acme", "raj@acmecorp.com", "Acme"],
    ["Raj Patel at Acme Staffing", "raj@acmehr.com", "Acme Staffing"], ["Raj Patel, Zenith Global, Inc.", "raj@zgi.com", "Zenith Global, Inc."], ["Zenith Global - Raj Patel", "raj@zgi.com", "Zenith Global"], ["Raj Patel - Zenith Global", "rp7@zgi.com", "Zenith Global"],
    ["Raj Patel, Zenith Global", "raj@zgi.com", "Zenith Global"], ["Raj Patel Acmecorp", "raj@acmecorp.com", "Acmecorp"],
  ])("keeps %s, whose company is not the name of the site", (sender, email, company) => {
    for (const closing of ["Thanks,\n", "Let me know.\n"]) for (const headers of [{}, { "List-Unsubscribe": "<mailto:x>" }] as Record<string, string>[]) {
      const s = one({ from: `"${sender}" <${email}>`, subject: "Role", text: `Role for you\n${closing}Raj Patel\nTechnical Recruiter\n${company}\n555-010-7150`, headers });
      expect(s).toMatchObject({ kind: "recruiter", exclusion: null, name: "Raj Patel", title: "Technical Recruiter", phone: "(555) 010-7150" });
    }
  });

  it.each([["Jane Doe (she/her)", "jane@acme.com", "Jane Doe"], ["Rita (Ritu) Verma", "rv@acme.com", "Rita Verma"], ["Verma, Rita (Clifyx)", "rv@clifyx.com", "Verma, Rita"], ["Verma, Rita", "rita@acme.com", "Verma, Rita"]])("%s is %s", (sender, email, name) => {
    expect(one({ from: `"${sender}" <${email}>`, subject: "Role" }).name).toBe(name);
  });

  it.each([
    ["Dan Cole Bright Staffing LLC", "dcole@bright.com", "Dan Cole", "Bright Staffing LLC"], ["De Souza, Maria", "mdesouza@bright.com", "Maria De Souza", "Bright Staffing LLC"], ["Maria", "mdesouza@bright.com", "Maria De Souza", "Bright Staffing LLC"],
    ["Raj Patel Zenith Global", "raj@zgi.com", "Raj Patel", null], ["Maria De Souza Tata Consultancy Services", "mdesouza@tcs.com", "Maria De Souza", "Tata Consultancy Services"],
  ])("reads the signature of %s, %s", (sender, email, name, company) => {
    for (const lines of [`${name}\nTechnical Recruiter\n${company ?? "Zenith Global"}`, `${name}\nTechnical Recruiter, ${company ?? "Zenith Global"}`]) {
      const s = one({ from: `"${sender}" <${email}>`, subject: "Role", text: `Let me know.\n${lines}\n555-010-7150`, headers: { "List-Unsubscribe": "<mailto:x>" } });
      expect(s).toMatchObject({ kind: "recruiter", name, title: "Technical Recruiter", company, phone: "(555) 010-7150" });
    }
  });

  it("the client in a job below the thanks", () => {
    expect(read("Raj Patel", "Thanks.\nSenior Technical Consultant\nInfosys Technologies\nDallas, TX\nLet me know.\nRaj", "raj@abcstaff.com")).toMatchObject({ company: null, title: null });
  });

  it.each(["Raj\nThanks,\nMary Wells\nAccount Manager\nCancer Treatment Services\n555-010-7199", "See below.\nThanks,\nMary Wells\nAccount Manager\nCancer Treatment Services\n555-010-7199", "Raj\n\nMary Wells\nAccount Manager\nCancer Treatment Services\n555-010-7199"])("the signature of someone else: %j", (text) => {
    expect(read("Raj Patel", text, "raj@abcstaff.com")).toMatchObject({ title: null, company: null, phone: null });
  });

  it.each(["Mary Wells\nAccount Manager", "Mary Wells, Account Manager", "Mary Wells | Account Manager"])("a second signature below the sender's: %j", (other) => {
    const rest = `${other}\nCancer Treatment Services\n555-010-7199`;
    expect(read("Raj Patel", `Raj\n${rest}`, "raj@abcstaff.com")).toMatchObject({ title: null, company: null, phone: null });
    expect(read("Raj Patel", `See below.\nThanks,\n${rest}`, "raj@abcstaff.com")).toMatchObject({ title: null, company: null, phone: null });
    expect(read("Raj Patel", `Raj Patel\nTechnical Recruiter\nABC Staff\n${rest}`, "raj@abcstaff.com")).toMatchObject({ title: "Technical Recruiter", company: "ABC Staff", phone: null });
  });

  it("a long name with many short lines, quickly", () => {
    // Processor time, because a busy computer makes the clock run on.
    const started = process.cpuUsage();
    for (const line of ["a\n", "a b, a | a\n", "Thanks\na\n"]) contactExtractor(line.repeat(25_000), { email: "a@b.com", senderName: "a ".repeat(100).trim() });
    expect(process.cpuUsage(started).user / 1000).toBeLessThan(1500);
  });

  it("the client whose requirement it is", () => {
    expect(read("Raj Patel", "Hi, this is Raj with Cognizant Technologies requirement.").company).toBeNull();
  });

  it("half an emoji, which the database refuses", () => {
    const s = one({ from: `${"a".repeat(199)}\u{1F600} <sam@acme.com>`, subject: "Role" });
    expect(s.senderName.isWellFormed() && s.name!.isWellFormed()).toBe(true);
    expect(one({ from: `${"a".repeat(119)}\u{1F600} <sam@acme.com>`, subject: "Role" }).name!.isWellFormed()).toBe(true);
  });

  it.each(["P: 555-010-7150 E: sam@acme.com", "Office: 555-010-7150 Ext - 102", "Phone: 555.010.7150 Email: sam@acme.com"])("the number in %j", (line) => {
    expect(read("Sam Lee", `Regards\nSam Lee\nRecruiter\n${line}`).phone).toBe("(555) 010-7150");
  });

  it("an address in the same line as the company", () => {
    expect(read("Sam Lee", "Regards\nSam Lee\nRecruiter\nSSI People | 100 Main St, Edison, NJ 08820", "sam@ssipeople.com").company).toBe("SSI People");
    expect(read("Sam Lee", "Regards\nSam Lee\nRecruiter\nBright Staffing LLC | 100 Main St, Edison, NJ 08820").company).toBe("Bright Staffing LLC");
  });

  it("control characters, which the database refuses", () => {
    const s = one({ from: "Sam\u0000 Lee <sam@acme.com>", subject: "Role", text: "Regards\nSam Lee\nRecruiter\nAcme Inc" });
    expect(s).toMatchObject({ senderName: "Sam Lee", name: "Sam Lee", company: "Acme Inc" });
  });
});

describe("whose emails are opened", () => {
  const readable = (mails: Mail[]) => collectSenders(mails.map(message), ME).filter(mayOpen).flatMap((s) => s.readable);

  it("from private addresses only those whose own subject is about a job", () => {
    expect(readable([{ from: "Mia <mia@gmail.com>", subject: "interview tomorrow?" }, { from: "Mia <mia@gmail.com>", subject: "My test results from the doctor" }])).toEqual(["m0"]);
    for (const domain of ["rediffmail.com", "yahoo.co.in", "yahoo.co.uk", "hotmail.co.uk", "outlook.fr", "live.in", "gmx.de", "web.de"]) expect(readable([{ from: `Mia <mia@${domain}>`, subject: "Family news" }])).toEqual([]);
  });
});

it.each(["Your interview appointment is confirmed", "Interview for the Java project role confirmed"])("keeps a recruiter who writes only %j", (subject) => {
  expect(one({ from: "Rita Verma <rita@clifyx.com>", subject })).toMatchObject({ kind: "potential", exclusion: null });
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

describe("the company of a colleague", () => {
  const signed = (name: string, company: string) => ({ from: `${name} <${name.split(" ")[0]!.toLowerCase()}@northpeak.com>`, subject: "Java role", text: `Hi,\nThanks,\n${name}\nTechnical Recruiter\n${company}` });
  const omar = { from: "Omar Diaz <omar@northpeak.com>", subject: "BI role", text: "Can we talk tomorrow?" };
  const of = (list: ReturnType<typeof find>, email: string) => { const s = list.find((x) => x.email === email)!; return [s.company, s.companySource]; };
  it("counts for someone at the same company address whose emails say nothing", () => {
    expect(of(find([signed("Rita Verma", "Northpeak Staffing"), omar]), "omar@northpeak.com")).toEqual(["Northpeak Staffing", "known_domain"]);
    expect(of(find([signed("Rita Verma", "Northpeak Staffing"), omar], [], [{ name: "NP", website: "https://northpeak.com" }]), "omar@northpeak.com")).toEqual(["NP", "saved_company"]);
  });
  it("does not count when the name has nothing to do with the address, or the address is at another part of a shared domain", () => {
    expect(of(find([signed("Rita Verma", "Evil Staffing LLC"), omar]), "omar@northpeak.com")).toEqual([null, null]);
    const at = (m: { from: string }, domain: string) => ({ ...m, from: m.from.replace("northpeak.com", domain) });
    expect(of(find([at(signed("Rita Verma", "Northpeak Staffing"), "northpeak.firm.in"), at(omar, "other.firm.in")]), "omar@other.firm.in")).toEqual([null, null]);
  });
  it("fits an address that adds to the name", () => {
    const at = (m: { from: string }) => ({ ...m, from: m.from.replace("northpeak.com", "quantumpeakit.com") });
    expect(of(find([at(signed("Rita Verma", "Quantum Peak Technologies")), at(omar)]), "omar@quantumpeakit.com")).toEqual(["Quantum Peak Technologies", "known_domain"]);
  });
  it("does not count when colleagues sign with different names, nor for private addresses", () => {
    expect(of(find([signed("Rita Verma", "Northpeak Staffing"), signed("Lena Koch", "Northpeak Solutions"), omar]), "omar@northpeak.com")).toEqual([null, null]);
    const mail = (m: { from: string }) => ({ ...m, from: m.from.replace("northpeak.com", "gmail.com") });
    expect(of(find([mail(signed("Rita Verma", "Northpeak Staffing")), mail(omar)]), "omar@gmail.com")).toEqual([null, null]);
  });
});

describe("what a check changes in the stored result", () => {
  const person = (email: string, more: Partial<Suggestion> = {}): Suggestion => ({ email, senderName: "", kind: "recruiter", exclusion: null, confidence: 50, name: null, title: null, titleSource: null, company: null, companySource: null, phone: null, count: 1, lastAt: "2026-06-01T00:00:00Z", lastSubject: "", youReplied: false, unread: false, ...more });
  const omar = "omar@northpeak.com";
  const signer = (company: string, name = "rita") => person(`${name}@northpeak.com`, { title: "Recruiter", company, companySource: "signature" });
  const known = person(omar, { title: "Recruiter", phone: "(555) 010-7150", company: "Old Guess", companySource: "known_domain" });
  const merged = (old: Suggestion[], ...found: Suggestion[]) => mergeChecks(old, found).find((s) => s.email === omar)!;
  it("keeps title and phone when only a company is known now, and takes that company instead of the older guess", () => {
    expect(merged([known], person(omar), signer("Northpeak Staffing"))).toMatchObject({ title: "Recruiter", phone: "(555) 010-7150", company: "Northpeak Staffing", companySource: "known_domain" });
    expect(merged([{ ...known, companySource: "saved_company" }], person(omar, { company: "New Name", companySource: "saved_company" }))).toMatchObject({ title: "Recruiter", company: "New Name" });
  });
  it("asks the colleagues of earlier checks too, and takes a guess back when nobody or not everyone signs so", () => {
    expect(merged([known, signer("Northpeak Staffing")], person(omar))).toMatchObject({ company: "Northpeak Staffing" });
    expect(merged([known], person(omar))).toMatchObject({ title: "Recruiter", company: null, companySource: null });
    expect(merged([known, signer("Northpeak Staffing")], person(omar), signer("Northpeak Solutions", "lena"))).toMatchObject({ company: null });
  });
  it("keeps what someone's own emails said, and who was left out while nothing was opened", () => {
    expect(merged([{ ...known, company: "Own Words LLC", companySource: "signature" }], person(omar), signer("Northpeak Staffing"))).toMatchObject({ company: "Own Words LLC", companySource: "signature" });
    expect(merged([person(omar, { exclusion: "bulk" })], person(omar, { unread: true }))).toMatchObject({ exclusion: "bulk" });
    expect(merged([person(omar, { exclusion: "auto_submitted" })], person(omar, { unread: true }))).toMatchObject({ exclusion: null });
    expect(merged([person(omar, { exclusion: "bulk" })], person(omar))).toMatchObject({ exclusion: null });
  });
  it("lets nothing found now replace what is known, field by field", () => {
    const signedBefore = person(omar, { name: "Omar Diaz", title: "Senior Recruiter", titleSource: "signature", company: "Northpeak Staffing", companySource: "signature", phone: "(555) 010-7150" });
    const all = { name: "Omar Diaz", title: "Senior Recruiter", company: "Northpeak Staffing", companySource: "signature", phone: "(555) 010-7150", exclusion: null };
    expect(merged([signedBefore], person(omar, { name: "Omar", title: "Recruiter", titleSource: "sender_name", count: 3 }))).toMatchObject({ ...all, count: 3 });
    expect(merged([signedBefore], person(omar, { title: "Team Lead", titleSource: "signature" }))).toMatchObject({ ...all, title: "Team Lead" });
    for (const exclusion of ["auto_submitted", "bulk"] as const) expect(merged([signedBefore], person(omar, { exclusion }))).toMatchObject(all);
    expect(merged([signedBefore], person(omar, { exclusion: "known_sender" }))).toMatchObject({ exclusion: "known_sender" });
  });
  it("passes the details of an address on when the person now uses another one more", () => {
    const before = person(omar, { name: "Omar Diaz", title: "Recruiter", titleSource: "signature", company: "Northpeak Staffing", companySource: "signature", phone: "(555) 010-7150" });
    const [first, second] = mergeChecks([before], [person("odiaz@northpeak.com", { name: "Omar Diaz" }), person(omar, { name: "Omar Diaz", exclusion: "duplicate" })]);
    const details = { title: "Recruiter", company: "Northpeak Staffing", phone: "(555) 010-7150" };
    expect([first, second]).toMatchObject([{ ...details, email: "odiaz@northpeak.com", exclusion: null }, { ...details, email: omar, exclusion: "duplicate" }]);
    expect(merged([second!], person(omar, { name: "Omar Diaz" }))).toMatchObject({ ...details, exclusion: null });
  });
  it("leaves out a bulk sender of whom only the sender's name is known", () => {
    expect(merged([person(omar, { title: "Recruiter", titleSource: "sender_name" })], person(omar, { exclusion: "bulk" }))).toMatchObject({ exclusion: "bulk" });
  });
  it("gives a new person no company when an earlier colleague signs differently", () => {
    const lee = person("lee@northpeak.com", { company: "Northpeak Staffing", companySource: "known_domain" });
    expect(mergeChecks([signer("Northpeak Solutions")], [signer("Northpeak Staffing", "omar"), lee])[1]).toMatchObject({ company: null });
  });
  it("returns only the people of this check", () => {
    expect(mergeChecks([signer("Northpeak Staffing")], [person(omar)]).map((s) => s.email)).toEqual([omar]);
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
  const long = [" ", "a ", "Senior ", "Aa.", "- ", "Aa Bb, ", "1 ", "555-010-", "your the ", "I am ", "I am a the ", "\n", "Thanks\n", "| ", "_1", "thanksaaaa", `thanks ${"a".repeat(280)}\n`, `Thanks${"b".repeat(280)}!\n`, "From: a\n"];
  const started = process.cpuUsage();
  for (const piece of long) {
    const bad = piece.repeat(50_000);
    expect(contactExtractor(bad, { email: "a@b.com", senderName: bad.slice(0, 200) })).toBeTruthy();
    one({ from: `${bad}<x@y.com>`, subject: bad, text: bad });
  }
  expect(process.cpuUsage(started).user / 1000).toBeLessThan(2500);
});

it("decides the same without a text as the first look does", () => {
  const s = collectSenders([message({ from: "Rita <rita@clifyx.com>", subject: "Data role" }, 0)], ME)[0]!;
  expect(senderClassifier(s, null)).toEqual({ kind: "potential", exclusion: null });
});
