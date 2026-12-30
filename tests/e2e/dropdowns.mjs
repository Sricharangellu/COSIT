// Dropdowns: using one never sends the form (issue 3), in the personal and the workspace forms. Also the duplicate warning
// (issue 2) and the stage dropdown (issue 4) on the personal pages. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { moveTo, runInBrowser } from "./harness.mjs";

await runInBrowser("Dropdowns test", async ({ base, create, person, signUp, step }) => {
  const ann = await person();
  let sent = 0;
  ann.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"]) sent++;
  });
  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();

  /** Uses every dropdown of a form by keyboard and by choosing a value. */
  const tryAll = async (form, name) => {
    await ann.waitForURL((url) => !url.search);
    const url = ann.url();
    const before = sent;
    const selects = form.locator("select");
    assert((await selects.count()) > 0, `${name} has dropdowns`);
    // From the last to the first: the type of a company decides whether the dropdown after it, the relationship, is shown.
    for (const select of (await selects.all()).reverse()) {
      const last = select.locator("option").last();
      await select.focus();
      await ann.keyboard.press("Enter");
      await ann.keyboard.press("Escape");
      await ann.keyboard.type((await last.innerText()).slice(0, 5));
      await ann.keyboard.press("Enter");
      await ann.keyboard.press("Escape");
      await select.selectOption(await last.getAttribute("value"));
      await ann.waitForTimeout(200);
      assert.equal(sent, before, `${name}: ${await select.getAttribute("name")} sent the form`);
    }
    assert.equal(ann.url(), url);
    step(`${name}: no dropdown sends the form`);
  };

  await ann.goto(`${base}/app/companies`);
  const company = ann.locator("form", { has: ann.getByLabel("Website") });
  await company.getByLabel("Name").fill("Vendor A");
  await tryAll(company, "Add company");
  await company.getByLabel("Type").selectOption("vendor");
  await company.getByRole("button", { name: /save|add/i }).click();
  await ann.getByText("Vendor A").first().waitFor();

  await ann.goto(`${base}/app/contacts`);
  const contact = ann.locator("form", { has: ann.getByLabel("LinkedIn") });
  const save = contact.getByRole("button", { name: "Save contact" });
  await save.click();
  const required = contact.getByText(/required/i).first();
  await required.waitFor();
  await contact.getByLabel("Name").fill("Rick");
  await required.waitFor({ state: "detached" });
  step("an error disappears once it is corrected");
  await tryAll(contact, "Add contact");
  await contact.getByLabel("Email").fill("rick@test.invalid");
  await save.click();
  await ann.waitForURL(/contacts\/[0-9a-f-]{36}$/);
  const first = ann.url();
  await ann.goto(`${base}/app/contacts`);
  await ann.locator("summary", { hasText: "Add a contact" }).click();
  await contact.getByLabel("Name").fill("Rick");
  await contact.getByLabel("Email").fill("rick@test.invalid");
  await save.click();
  await contact.getByRole("button", { name: "Save anyway" }).click();
  await ann.waitForURL(/contacts\/[0-9a-f-]{36}$/);
  assert.notEqual(ann.url(), first);
  step("a duplicate contact gives a warning, and can be saved anyway");

  await ann.goto(`${base}/app/jobs/new`);
  await ann.locator("button:enabled", { hasText: "Read the posting" }).waitFor(); // the scripts are there, so the link stays on the page
  await ann.getByRole("link", { name: "Fill in the form yourself" }).click();
  const job = ann.locator("form", { has: ann.getByLabel("Job title") });
  await job.getByText("More details").click();
  await job.getByLabel("Job title").fill("Developer");
  await tryAll(job, "Add job");
  await job.getByRole("button", { name: "Save job" }).click();
  await ann.waitForURL(/jobs\/[0-9a-f-]{36}$/);
  const submission = ann.locator("form", { has: ann.getByRole("button", { name: "Add submission" }) });
  await tryAll(submission, "Add submission");
  await submission.getByLabel("Vendor", { exact: true }).selectOption({ label: "Vendor A" });
  await submission.getByLabel("Status").selectOption("prospect");
  await submission.getByRole("button", { name: "Add submission" }).click();
  const stage = ann.getByRole("combobox", { name: /^Move to/ });
  await moveTo(ann.locator("main"), "submitted", { asks: true });
  await ann.getByText(/· Submitted /).waitFor();
  assert.equal(await stage.inputValue(), "submitted");
  step("the stage dropdown saves, and shows the new stage without a reload");
  await ann.goto(`${base}/app/tasks`);
  await tryAll(ann.locator("form", { has: ann.getByLabel("New follow-up") }), "Add task");

  await ann.goto(`${base}/onboarding`);
  const acme = await create(ann, "My company", "Acme");
  for (const page of ["contacts", "companies", "jobs", "candidates"]) {
    await ann.goto(`${acme}/${page}`);
    for (const closed of await ann.locator("main details:not([open]) > summary").all()) await closed.click();
    const forms = ann.locator('form:has(input[name="$workspace"]):has(select:visible)');
    assert((await forms.count()) > 0, `${page} has a form`);
    for (const form of await forms.all()) await tryAll(form, `Workspace ${page}`);
  }
});
