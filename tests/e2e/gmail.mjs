// Suggested from Gmail, from the check to the saved contact, with invented emails. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { createCipheriv, randomBytes } from "node:crypto";
import { runInBrowser } from "./harness.mjs";

const key = randomBytes(32);
process.env.GMAIL_TOKEN_KEY = key.toString("base64");
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_SECRET = "test";
process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --import ${new URL("fake-gmail.mjs", import.meta.url)}`;
/** As encryptToken() in src/lib/gmail.ts does it. */
const seal = (text) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const sealed = Buffer.concat([cipher.update(text), cipher.final()]);
  return ["v1", ...[iv, cipher.getAuthTag(), sealed].map((p) => p.toString("base64url"))].join(".");
};

await runInBrowser("Gmail test", async ({ api, base, person, shot, signUp, step }) => {
  const query = async (text) => (await api.pool.query(text)).rows;
  const ann = await person();
  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.waitForURL(`${base}/app`);
  await api.pool.query("insert into public.gmail_connections (user_id, google_email, refresh_token_enc) select id, 'ann@gmail.com', $1 from auth.users", [seal("token")]);

  await ann.goto(`${base}/app/contacts/suggestions`);
  const card = (email) => ann.getByRole("listitem").filter({ hasText: email });
  const values = (email) => Promise.all(["Name", "Title", "Company", "Phone"].map((l) => card(email).getByLabel(l).inputValue()));
  await card("rita@clifyx.com").waitFor();
  assert.deepEqual(await values("rita@clifyx.com"), ["Rita Verma", "Senior Technical Recruiter", "Clifyx", "(555) 010-7150"]);
  assert.deepEqual(await values("omar@genesis10.com"), ["Omar Diaz", "", "Genesis10", ""]);
  assert.deepEqual(await values("sam@quantomtech.com"), ["Sam Lee", "", "", ""]);
  assert.equal(await ann.getByRole("main").getByRole("listitem").count(), 3);
  assert.match(await ann.getByRole("main").getByRole("listitem").first().innerText(), /rita@clifyx\.com[^]*Recruiter/);
  await shot(ann, "gmail-suggestions");
  step("recruiters come first with their details, what is unknown stays empty, and programs and Google Voice are left out");

  const rows = await query("select * from public.gmail_suggestions");
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.filter((r) => r.exclusion_reason).map((r) => r.exclusion_reason).sort(), ["google_voice", "known_sender", "known_sender"]);
  assert.equal(rows.find((r) => r.kind === "google_voice").phone, "(555) 010-7199");
  assert.doesNotMatch(JSON.stringify(rows), /MARKER|role|Lunch|paused/);
  step("the result is stored with its reasons, without any text or subject");

  await ann.setViewportSize({ width: 390, height: 800 });
  assert.ok(await ann.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scrolling");
  await shot(ann, "gmail-suggestions-phone");
  await card("rita@clifyx.com").getByRole("button", { name: "Save contact" }).click();
  await ann.getByText("Rita Verma saved with 1 email logged.").waitFor();
  const [rita] = await query("select c.full_name, c.title, c.phone, o.name from public.contacts c join public.companies o on o.id = c.company_id");
  assert.deepEqual(rita, { full_name: "Rita Verma", title: "Senior Technical Recruiter", phone: "(555) 010-7150", name: "Clifyx" });
  await ann.reload();
  await card("omar@genesis10.com").waitFor();
  assert.equal(await card("rita@clifyx.com").count(), 0);
  step("a saved person becomes a contact with their company and emails, and is not suggested again. It fits a phone");

  await query("delete from public.gmail_connections");
  assert.equal((await query("select 1 from public.gmail_suggestions")).length, 0);
  step("without the connection nothing of the check is left");
}, { jobSearch: false });
