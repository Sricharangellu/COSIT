// From sign-up to a first submission on a phone: the start page, a job, and a vendor added inside the form. Then the questions about a vendor
// that looks the same and about a second vendor with a right to represent (RTR), in the form, the menu and the change of several.
// How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("First submission test", async ({ api, base, person, shot, signUp, step }) => {
  const { pool } = api;
  const ann = await person({ viewport: { width: 375, height: 740 }, timezoneId: "America/Chicago" });
  const main = ann.locator("main");
  const rows = async (query, ...values) => (await pool.query(query, values)).rows;
  const fits = async () => assert.ok((await ann.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0, "no scrolling sideways");

  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.getByRole("heading", { name: "Welcome, Ann" }).waitFor();
  assert.equal(await main.getByRole("link", { name: "Add who submitted you" }).count(), 0);
  await fits();
  await shot(ann, "first-1-welcome");
  await main.getByRole("link", { name: "Add a job" }).click();
  await ann.goto(`${base}/app/jobs/new?by=hand`);
  await ann.getByLabel("Job title").fill("Data Engineer");
  await ann.getByRole("button", { name: "Save job" }).click();
  await ann.getByRole("heading", { level: 1, name: "Data Engineer" }).waitFor();
  const job = new URL(ann.url()).pathname;
  await ann.goto(`${base}/app`);
  await ann.getByRole("heading", { name: "Get started" }).waitFor();
  await main.getByText("Step 1: done").waitFor();
  await fits();
  await shot(ann, "first-2-card");
  await main.getByRole("link", { name: "Add who submitted you" }).click();
  await ann.waitForURL((url) => url.pathname === job && url.hash === "#add-submission");

  const form = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Add submission" }) });
  const vendor = form.getByLabel("Vendor", { exact: true });
  const name = form.getByLabel("Name of the new vendor");
  const save = () => form.getByRole("button", { name: "Add submission" }).click();
  assert.equal(await name.isVisible(), false);
  await vendor.selectOption({ label: "New vendor (not in this list)" });
  await save();
  await form.getByText("The name of the vendor is required").waitFor();
  assert.equal(await name.evaluate((el) => el === document.activeElement), true, "the focus is where the name is missing");
  await name.fill("TechStaff");
  await form.getByLabel("Right to represent (RTR)").selectOption("signed");
  await form.getByLabel("RTR expires on").fill("2999-03-03");
  await fits();
  await shot(ann, "first-3-form");
  await save();
  await main.getByText("TechStaff is now in your vendors.").waitFor();
  assert.deepEqual(await rows("select c.name, c.kind, s.rtr from public.submissions s join public.companies c on c.id = s.vendor_id"), [{ name: "TechStaff", kind: "vendor", rtr: "signed" }]);
  await ann.goto(`${base}/app`);
  await ann.getByRole("heading", { name: "Pipeline" }).waitFor();
  assert.equal(await main.getByText("Get started").count(), 0);
  step("from sign-up to a first submission on a phone, with a vendor that is added on the way");

  const open = async () => {
    await ann.goto(`${base}${job}`);
    await ann.getByText("Add a vendor submission").click();
  };
  const count = async () => (await rows("select (select count(*) from public.companies)::int as companies, (select count(*) from public.submissions)::int as submissions"))[0];
  await open();
  await vendor.selectOption({ label: "New vendor (not in this list)" });
  await name.fill("TechStaff Inc");
  await form.getByLabel("Right to represent (RTR)").selectOption("signed");
  await form.getByLabel("Notes").fill("Typed");
  await save();
  const alike = form.getByRole("group", { name: /^You may have this vendor already/ });
  await alike.waitFor();
  await fits();
  await shot(ann, "first-4-similar");
  await name.press("Enter"); // answers nothing
  await alike.waitFor();
  assert.deepEqual(await count(), { companies: 1, submissions: 1 });
  await alike.getByRole("button", { name: "Add as a new vendor" }).click();
  const question = form.getByText(/^TechStaff has your signed right to represent \(RTR\) for this job until Mar 3, 2999\./);
  await question.waitFor();
  assert.deepEqual([await name.inputValue(), await form.getByLabel("Notes").inputValue()], ["TechStaff Inc", "Typed"]);
  await fits();
  await shot(ann, "first-5-rtr-question");
  assert.deepEqual(await count(), { companies: 1, submissions: 1 });
  await form.getByRole("button", { name: "Save anyway" }).click();
  await main.getByText("TechStaff Inc is now in your vendors.").waitFor();
  assert.deepEqual(await count(), { companies: 2, submissions: 2 });
  step("a vendor that looks the same, then a second RTR: each question is asked, nothing typed is lost, and nothing is saved before the last answer");

  await open();
  await vendor.selectOption({ label: "New vendor (not in this list)" });
  await name.fill("techstaff");
  await save();
  const twice = form.getByRole("group", { name: "Possible duplicate submission" });
  await twice.waitFor();
  await name.fill("Northgate");
  assert.equal(await twice.count(), 0, "another name is another question");
  await save();
  await main.getByText("Northgate is now in your vendors.").waitFor();
  step("an existing name is the existing vendor, and typing another one closes its question");

  await ann.setViewportSize({ width: 1200, height: 900 });
  await ann.goto(`${base}${job}`);
  const card = main.locator("li[id^=submission-]").filter({ hasText: "Northgate" });
  await card.getByRole("combobox", { name: /^Move to/ }).selectOption("rtr_pending");
  await card.getByRole("button", { name: "Move", exact: true }).click();
  const moving = card.getByRole("group", { name: "Move to RTR pending?" });
  await moving.getByText(/TechStaff has your signed right .* TechStaff Inc has your signed right .* Decide before you sign\./).waitFor();
  await shot(ann, "first-6-menu");
  await moving.getByRole("button", { name: "Cancel" }).click();
  const rtr = async () => (await rows("select s.rtr from public.submissions s join public.companies c on c.id = s.vendor_id where c.name = 'Northgate'"))[0].rtr;
  assert.equal(await rtr(), "not_requested");
  await card.getByRole("combobox", { name: /^Move to/ }).selectOption("rtr_pending");
  await card.getByRole("button", { name: "Move", exact: true }).click();
  await moving.getByRole("button", { name: "Move anyway" }).click();
  await card.getByText("RTR pending", { exact: false }).first().waitFor();
  await card.getByText(/moved to RTR pending/).waitFor();
  assert.equal(await rtr(), "pending");
  step("the menu asks before a second vendor gets the RTR, and never blocks");
});
