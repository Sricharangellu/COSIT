// Contacts, companies, tasks and import, shared in a company and separate from everything else. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("CRM test", async ({ api, base, supabaseUrl, create, invite, person, shot, signUp, step }) => {
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  const addContact = async (page, ws, fields) => {
    await page.goto(`${ws}/contacts`);
    const form = page.locator("details", { hasText: "Add a contact" });
    if (!(await form.evaluate((d) => d.open))) await form.locator("summary").click();
    for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value);
    await button(page, "Save contact").click();
  };
  const listed = async (page, url) => {
    await page.goto(url);
    await page.getByRole("heading", { name: "Contacts", exact: true }).waitFor();
    return page.getByRole("main").getByRole("listitem").getByRole("link").allTextContents();
  };

  const ann = await person({ timezoneId: "America/Chicago" }); // the app itself runs in UTC
  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.waitForURL(/\/app$/);

  // The job search pages and the personal workspace show the same records.
  await ann.goto(`${base}/app/contacts`);
  await ann.locator("form").filter({ has: button(ann, "Save contact") }).getByLabel("Name", { exact: true }).fill("Private Pat");
  await button(ann, "Save contact").click();
  await ann.getByRole("heading", { name: "Private Pat" }).waitFor();
  await ann.goto(`${base}/workspaces`);
  await ann.waitForURL(/\/w\//);
  const personal = ann.url();
  assert.deepEqual(await listed(ann, `${personal}/contacts`), ["Private Pat"]);
  step("contacts from the job search pages are in the personal workspace");

  await ann.goto(`${base}/onboarding`);
  const acme = await create(ann, "My company", "Acme Staffing");
  await addContact(ann, acme, { Name: "Rick Rivera", Company: "Vendor One", Email: "rick@vendor.test", Phone: "+1 555 010 2030", Tags: "Java, texas", "Next follow-up": "2020-01-02" });
  await ann.getByRole("heading", { name: "Rick Rivera" }).waitFor();
  const rick = ann.url();
  assert.deepEqual(await listed(ann, `${personal}/contacts`), ["Private Pat"]);
  await ann.goto(`${base}/app/contacts`);
  await ann.getByRole("link", { name: "Private Pat" }).waitFor();
  assert.equal(await ann.getByText("Rick Rivera").count(), 0, "company contacts stay out of the job search");
  step("company contacts do not appear in personal pages, or the other way around");

  await addContact(ann, acme, { Name: "Richard Rivera", Email: "RICK@vendor.test", Notes: "Met at a fair" });
  await ann.getByText("This person may already be saved.").waitFor();
  assert.equal(await ann.getByLabel("Notes", { exact: true }).inputValue(), "Met at a fair", "nothing typed is lost");
  await shot(ann, "crm-1-duplicate-warning");
  await button(ann, "Save as a new contact").click();
  await ann.getByRole("heading", { name: "Richard Rivera" }).waitFor();
  ann.on("dialog", (d) => d.accept());
  await ann.goto(`${acme}/contacts/duplicates`);
  await ann.getByText("Same email").waitFor();
  await shot(ann, "crm-2-duplicates");
  await ann.getByRole("button", { name: "Keep Rick Rivera and merge Richard Rivera into it" }).click();
  await ann.getByText("No duplicates found").waitFor();
  await ann.goto(rick);
  await ann.getByText("Met at a fair").first().waitFor();
  step("warn about a duplicate, save anyway, then merge without losing details");

  await button(ann, "Log it").click();
  await ann.getByText("Enter what happened").waitFor();
  await ann.getByLabel("Type", { exact: true }).last().selectOption("call");
  await ann.getByLabel("What happened").fill("Asked for a new rate");
  await button(ann, "Log it").click();
  await ann.getByRole("listitem").filter({ hasText: "Asked for a new rate" }).waitFor();
  await ann.getByLabel("New task").fill("Send Rick the contract");
  await ann.getByLabel("Due", { exact: true }).fill("2020-01-02T09:30");
  await button(ann, "Add task").click();
  await ann.getByText("Due Jan 2, 2020, 9:30 AM").waitFor();
  assert.equal((await api.pool.query("select due_at from public.tasks where title = 'Send Rick the contract'")).rows[0].due_at.toISOString(), "2020-01-02T15:30:00.000Z");
  await shot(ann, "crm-3-contact");
  await ann.goto(acme);
  await ann.getByRole("link", { name: "Rick Rivera" }).first().waitFor();
  await ann.getByText("Send Rick the contract").waitFor();
  await ann.getByText("Overdue").waitFor();
  await shot(ann, "crm-4-home");
  step("log a call and a task in the visitor's time zone; Home shows what is due");

  await ann.goto(`${acme}/contacts/import`);
  const csv = "Name,Company,Email,Phone,Type,Birthday\nCara Cole,Vendor One,cara@x.test,,Recruiter,1 May\nRick again,,rick@vendor.test,,,\n,,none@x.test,,,\n\"Dee, Jr.\",New Co,dee@x.test,,client,\n";
  await ann.getByLabel("CSV file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await button(ann, "Import contacts").click();
  await ann.getByText("2 contacts imported, 2 skipped.").waitFor();
  for (const t of ["Columns not imported: Birthday", "Row 3 (Rick again): Already saved (same email or phone)", "Row 4: Enter a name"]) await ann.getByText(t).waitFor();
  await shot(ann, "crm-5-import");
  await ann.getByLabel("CSV file").setInputFiles({ name: "x.csv", mimeType: "text/csv", buffer: Buffer.from([0xff, 0xfe, 0x00]) });
  await button(ann, "Import contacts").click();
  await ann.getByText("This is not a CSV text file.").waitFor();
  step("import a spreadsheet, with a reason for every skipped row");

  assert.deepEqual(await listed(ann, `${acme}/contacts?q=dee,`), ["Dee, Jr."]);
  assert.deepEqual(await listed(ann, `${acme}/contacts?type=recruiter`), ["Cara Cole"]);
  assert.deepEqual((await listed(ann, `${acme}/contacts?tag=java`))[0], "Rick Rivera");
  assert.deepEqual((await listed(ann, `${acme}/contacts?show=due`))[0], "Rick Rivera");
  assert.deepEqual(await listed(ann, `${acme}/contacts?q=${encodeURIComponent("x%,id.neq.0)")}`), []);
  await listed(ann, `${acme}/contacts?page=99`);
  await ann.goto(`${acme}/companies?q=vendor`);
  await ann.getByRole("listitem").filter({ hasText: "Vendor One" }).getByText("2 contacts").waitFor();
  step("search and filter contacts and companies");

  const join = async (name, role) => {
    await ann.goto(`${acme}/team`);
    const link = await invite(ann, `${name.toLowerCase()}@test.invalid`, role);
    const page = await person();
    await page.goto(link);
    await page.getByRole("link", { name: "Create a free account" }).click();
    await page.waitForURL(/signup/);
    await signUp(page, name);
    await button(page, "Join workspace").click();
    await page.waitForURL(acme);
    return page;
  };
  const mia = await join("Mia", "Member");
  await mia.goto(rick);
  await mia.getByText("Edit contact").click();
  await mia.getByLabel("Looked after by").selectOption({ label: "Mia" });
  await button(mia, "Save changes").click();
  await mia.getByText("Contact saved.").waitFor();
  await mia.goto(`${acme}/tasks`);
  assert.equal(await mia.getByText("Send Rick the contract").count(), 1, "a task for anyone is in everyone's list");
  await mia.getByLabel("New task").fill("Task for Ann");
  await mia.getByLabel("For", { exact: true }).selectOption({ label: "Ann" });
  await button(mia, "Add task").click();
  await mia.getByText("Task added.").waitFor();
  assert.equal(await mia.getByText("Task for Ann").count(), 0);
  await ann.goto(`${acme}/tasks`);
  await ann.getByRole("button", { name: "Finish Task for Ann" }).click();
  await ann.getByRole("button", { name: "Reopen Task for Ann" }).waitFor();
  assert.deepEqual((await listed(mia, `${acme}/contacts?show=mine`))[0], "Rick Rivera");
  step("a colleague edits a shared contact and gives someone else a task");

  const fred = await join("Fred", "Finance");
  await fred.goto(rick);
  await fred.getByText("Asked for a new rate").waitFor();
  assert.equal(await fred.getByRole("main").getByRole("button").count(), 0, "finance can look but not change");
  const omar = await person();
  await omar.goto(`${base}/signup`);
  await signUp(omar, "Omar");
  await omar.waitForURL(/\/app$/);
  await omar.goto(`${base}/workspaces`);
  await omar.waitForURL(/\/w\//);
  const omars = omar.url();
  for (const url of [rick, `${acme}/contacts`, `${acme}/companies`, `${acme}/tasks`, rick.replace(acme, omars)]) {
    await omar.goto(url);
    await omar.getByRole("heading", { name: "Page not found" }).waitFor();
    assert(!/Rick|Acme/.test(await omar.content()), "nothing leaks into the page");
  }
  step("finance can only read; another company sees nothing, even with the exact address");

  // The same requests a browser script could send with Omar's own sign-in, straight to the data API.
  const { access_token } = await (await fetch(`${supabaseUrl}/auth/v1/token`, { method: "POST", body: JSON.stringify({ email: "omar@test.invalid", password: "correct horse 1" }) })).json();
  const call = (path, init = {}) =>
    fetch(`${supabaseUrl}/rest/v1/${path}`, { ...init, headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json", "x-workspace": acme.split("/w/")[1], prefer: "return=representation" } });
  for (const t of ["contacts", "companies", "tasks", "activities"]) assert.deepEqual(await (await call(t)).json(), [], `${t} of another company`);
  assert.deepEqual(await (await call("contacts?full_name=not.is.null", { method: "PATCH", body: '{"full_name":"x"}' })).json(), []);
  assert.equal((await fetch(`${supabaseUrl}/rest/v1/contacts`)).status, 401);
  step("calling the data API directly gives nothing either");

  await ann.goto(rick);
  await ann.getByRole("button", { name: "Delete Rick Rivera" }).click();
  await ann.waitForURL(`${acme}/contacts`);
  await ann.goto(`${acme}/settings`);
  await ann.getByText("deleted the contact Rick Rivera").waitFor();
  await ann.setViewportSize({ width: 390, height: 800 });
  for (const path of ["", "/contacts", "/companies", "/tasks", "/contacts/import"]) {
    await ann.goto(acme + path);
    assert(await ann.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scrolling on a phone: ${path}`);
  }
  await ann.goto(`${acme}/contacts`);
  await shot(ann, "crm-6-phone");
  step("deleting is logged; pages fit a phone");

  // Refused requests above are expected; anything else means that a page asked for something that does not exist.
  const unexpected = api.apiErrors.filter((e) => !/PGRST103|^GET \/rest\/v1\/contacts 401/.test(e));
  assert.deepEqual(unexpected, []);
});
