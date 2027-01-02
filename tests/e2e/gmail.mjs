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

  await ann.goto(`${base}/app/settings`);
  await ann.getByText("No complete sync since you connected Gmail.").waitFor();
  await ann.goto(`${base}/app/contacts/suggestions`);
  const card = (email) => ann.getByRole("listitem").filter({ hasText: email });
  const values = (email) => Promise.all(["Name", "Title", "Company", "Phone"].map((l) => card(email).getByLabel(l).inputValue()));
  await card("rita@clifyx.com").waitFor();
  assert.deepEqual(await values("rita@clifyx.com"), ["Rita Verma", "Senior Technical Recruiter", "Clifyx", "(555) 010-7150"]);
  assert.deepEqual(await values("omar@genesis10.com"), ["Omar Diaz", "", "Genesis10", ""]);
  assert.deepEqual(await values("sam@quantomtech.com"), ["Sam Lee", "", "", ""]);
  assert.equal(await ann.getByRole("main").getByRole("listitem").count(), 3);
  assert.match(await ann.getByRole("main").getByRole("listitem").first().innerText(), /rita@clifyx\.com[^]*Recruiter/);
  // Local review controls must not reread Gmail, discard edits, or save skipped contacts.
  const scan = await query("select last_scanned_at from public.gmail_connections");
  const search = ann.getByLabel("Search suggestions");
  await card("omar@genesis10.com").getByLabel("Title").fill("Account manager");
  await search.fill("CLIFYX");
  await ann.getByText("1 suggestion", { exact: true }).waitFor();
  assert.equal(await card("rita@clifyx.com").count(), 1);
  assert.equal(await card("omar@genesis10.com").count(), 0);
  await ann.getByRole("button", { name: "Clear filters", exact: true }).click();
  await card("omar@genesis10.com").waitFor();
  assert.equal(await card("omar@genesis10.com").getByLabel("Title").inputValue(), "Account manager");
  await ann.getByLabel("Sender type").selectOption("recruiter");
  await ann.getByText("1 suggestion", { exact: true }).waitFor();
  assert.equal(await card("rita@clifyx.com").count(), 1);
  await ann.getByRole("button", { name: "Clear filters", exact: true }).click();
  await search.fill("no matching person");
  await ann.getByText("No matching suggestions", { exact: true }).waitFor();
  await ann.getByRole("button", { name: "Clear filters", exact: true }).click();
  await card("omar@genesis10.com").getByRole("button", { name: "Skip", exact: true }).click();
  await ann.getByText("2 to review · 0 saved · 1 skipped", { exact: true }).waitFor();
  assert.equal(await card("omar@genesis10.com").count(), 0);
  await ann.getByRole("button", { name: "Restore skipped (1)", exact: true }).click();
  await card("omar@genesis10.com").waitFor();
  assert.equal(await card("omar@genesis10.com").getByLabel("Title").inputValue(), "Account manager");
  assert.equal((await query("select id from public.contacts")).length, 0);
  assert.deepEqual(await query("select last_scanned_at from public.gmail_connections"), scan);
  await ann.getByText("3 to review · 0 saved · 0 skipped", { exact: true }).waitFor();
  step("search, sender filter, skip and restore preserve edited forms without saving contacts");

  await shot(ann, "gmail-suggestions");
  step("recruiters are shown with their details, what is unknown stays empty, and programs and Google Voice are left out");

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
  await ann.getByText("2 to review · 1 saved · 0 skipped", { exact: true }).waitFor();
  const [rita] = await query("select c.full_name, c.title, c.phone, o.name from public.contacts c join public.companies o on o.id = c.company_id");
  assert.deepEqual(rita, { full_name: "Rita Verma", title: "Senior Technical Recruiter", phone: "(555) 010-7150", name: "Clifyx" });
  const checked = await query("select last_scanned_at from public.gmail_connections");
  await ann.reload();
  await card("omar@genesis10.com").waitFor();
  await ann.getByText(/^Found by your checks so far/).waitFor();
  assert.deepEqual(await query("select last_scanned_at from public.gmail_connections"), checked, "opening the page again does not read Gmail");
  assert.equal(await card("rita@clifyx.com").count(), 0);
  await ann.getByText("2 suggestions").waitFor();
  step("a saved person becomes a contact with their company and emails, and is not suggested again. It fits a phone");

  await ann.setViewportSize({ width: 1280, height: 800 });
  const old = new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10);
  assert.equal(await ann.getByLabel("Period").inputValue(), "last:30");
  await ann.getByLabel("Period").selectOption("Month");
  await ann.getByLabel("Any day in the month").fill(old);
  await ann.getByText("not applied yet").waitFor();
  assert.equal(await card("omar@genesis10.com").count(), 1, "nothing changes before Apply");
  await shot(ann, "gmail-period");
  await ann.getByRole("button", { name: "Apply" }).click();
  await card("nora@oldvendor.com").waitFor();
  await ann.getByText("1 suggestion", { exact: true }).waitFor();
  await ann.reload();
  await card("nora@oldvendor.com").waitFor();
  assert.equal(await ann.getByLabel("Any day in the month").inputValue(), old);
  assert.equal((await query("select 1 from public.gmail_suggestions where email in ('omar@genesis10.com', 'nora@oldvendor.com')")).length, 2);
  await ann.getByRole("button", { name: "Next", exact: true }).click();
  await ann.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await ann.getByLabel("Any day in the month").inputValue(), old);
  await ann.getByRole("button", { name: "Clear filter" }).click();
  await card("omar@genesis10.com").waitFor();
  assert.equal(await card("nora@oldvendor.com").count(), 0);
  step("a month from the calendar finds older people, is remembered, and deletes nothing");

  // Back brings what the check found, and nothing found is no reason to read Gmail again.
  const last = await query("select last_scanned_at from public.gmail_connections");
  await ann.getByRole("link", { name: "Recruiters", exact: true }).first().click();
  await ann.waitForURL(/\/app\/contacts\?/);
  await ann.goBack();
  await ann.getByText(/^Found by your checks so far/).waitFor();
  await card("omar@genesis10.com").waitFor();
  await query("delete from public.gmail_suggestions");
  await ann.goto(`${base}/app/contacts/suggestions`);
  await ann.getByText("No one to suggest").waitFor();
  assert.deepEqual(await query("select last_scanned_at from public.gmail_connections"), last);
  await ann.getByRole("button", { name: "Apply" }).click();
  await card("omar@genesis10.com").waitFor();
  step("Gmail is read at the first visit and after Apply, not when the page is opened again");

  await query("update public.contacts set created_at = now() - interval '40 days', last_contacted_at = now() - interval '1 day'");
  await query("insert into public.contacts (workspace_id, user_id, full_name, last_contacted_at) select workspace_id, user_id, 'Quiet Quinn', now() - interval '200 days' from public.contacts limit 1");
  await ann.goto(`${base}/app/contacts`);
  const shown = async (heading, ...names) => {
    await ann.getByRole("heading", { name: heading }).waitFor();
    assert.deepEqual((await ann.locator("tbody tr td:first-child a").allInnerTexts()), names);
  };
  const filter = async (date, period) => {
    await ann.getByLabel("Date", { exact: true }).selectOption(date);
    await ann.getByLabel("Period").selectOption(period);
    await ann.getByRole("button", { name: "Apply" }).click();
  };
  await shown("Contacts (2)", "Quiet Quinn", "Rita Verma");
  await filter("Added to COSIT", "Last 30 days");
  await shown("Contacts (1)", "Quiet Quinn");
  await filter("Last contact", "Last 30 days");
  await ann.locator("tbody").getByText("Rita Verma").waitFor();
  await shown("Contacts (1)", "Rita Verma");
  await shot(ann, "contacts-period");
  await filter("No contact since the start", "Last 90 days");
  await ann.locator("tbody").getByText("Quiet Quinn").waitFor();
  await shown("Contacts (1)", "Quiet Quinn");
  await ann.reload();
  await shown("Contacts (1)", "Quiet Quinn");
  await ann.setViewportSize({ width: 390, height: 800 });
  assert.ok(await ann.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scrolling");
  await ann.getByLabel("Period").selectOption("Custom range");
  await shot(ann, "contacts-period-phone");
  await ann.getByRole("button", { name: "Clear filter" }).click();
  await shown("Contacts (2)", "Quiet Quinn", "Rita Verma");
  assert.deepEqual(await query("select page, period, date_field from public.page_filters order by page"), [{ page: "contacts", period: "all", date_field: "created" }, { page: "gmail_suggestions", period: "last:30", date_field: "last_email" }]);
  step("contacts are filtered by the day they were added or by the last contact, and each page remembers its own filter");

  await query("delete from public.gmail_connections");
  assert.equal((await query("select 1 from public.gmail_suggestions")).length, 0);
  step("without the connection nothing of the check is left");
}, { jobSearch: false });
