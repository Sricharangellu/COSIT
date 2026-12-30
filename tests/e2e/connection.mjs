// What happens to a form and a page when something goes wrong: an unfinished date, a lost connection, and a sign-in service that does not answer. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("Connection test", async ({ api, base, create, person, shot, signUp, step }) => {
  const lost = "We couldn't reach COSIT. Your text is still here. It may already be saved: open COSIT in a new tab to check before you try again.";
  const ann = await person();
  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
  const { rows: [{ id: workspace, uid }] } = await api.pool.query("select w.id, w.created_by as uid from public.workspaces w join auth.users u on u.id = w.created_by where u.email = 'ann@test.invalid'");
  const { rows: [{ id: contact }] } = await api.pool.query("insert into public.contacts (workspace_id, user_id, full_name) values ($1, $2, 'Rita Recruiter') returning id", [workspace, uid]);
  const note = "Long call about the contract. ".repeat(40).trim();
  const saved = async () => (await api.pool.query("select summary from public.activities where contact_id = $1", [contact])).rows.map((r) => r.summary);

  await ann.goto(`${base}/app/contacts/${contact}`);
  await ann.getByLabel("What happened").fill(note);
  await ann.context().setOffline(true);
  await ann.getByRole("button", { name: "Log it" }).click();
  await ann.getByRole("alert").filter({ hasText: lost }).waitFor();
  assert.equal(await ann.getByLabel("What happened").inputValue(), note);
  await shot(ann, "connection-1-offline");
  await ann.context().setOffline(false);
  assert.deepEqual(await saved(), []);
  await ann.getByRole("button", { name: "Log it" }).click();
  await ann.getByRole("listitem").filter({ hasText: note }).waitFor();
  assert.deepEqual(await saved(), [note]);
  step("a long note survives a lost connection, and is saved once afterwards");

  await ann.getByText("Edit contact details").click();
  await ann.getByRole("button", { name: "Delete", exact: true }).last().click();
  const confirm = ann.locator("form").filter({ hasText: "Delete Rita Recruiter" });
  await ann.context().setOffline(true);
  await confirm.getByRole("button", { name: "Delete" }).click();
  await ann.getByRole("alert").filter({ hasText: "We couldn't reach COSIT. Check whether it worked, then try again." }).waitFor();
  await ann.context().setOffline(false);
  step("so does a delete button, without speaking of text");

  await ann.getByRole("button", { name: "Cancel" }).click();
  const focused = (locator) => locator.evaluate((el) => el === document.activeElement);
  const remove = ann.getByRole("button", { name: "Delete", exact: true }).last();
  assert(await focused(remove), "cancelling returns to the button");
  await ann.keyboard.press("Enter");
  assert(await focused(ann.getByRole("button", { name: "Cancel" })), "the question gets the focus");
  await ann.keyboard.press("Enter");
  assert(await focused(remove));
  step("the keyboard stays at a delete button and its question");

  /** The field has the focus, is marked as wrong, and is connected to its message. */
  const wrong = async (page, field, message) => {
    await page.locator("[data-field-error]").filter({ hasText: message }).waitFor();
    assert(await focused(field), "the field has the focus");
    assert.equal(await field.getAttribute("aria-invalid"), "true");
    assert.equal(await field.evaluate((el) => document.getElementById(el.getAttribute("aria-describedby"))?.textContent), message);
    await field.locator("visible=true").waitFor();
  };
  const unfinished = "Add a time too, or clear the date";
  const typeDate = async (page, field) => {
    await field.focus();
    await page.keyboard.type("01022027");
    assert.deepEqual(await field.evaluate((el) => [el.value, el.validity.badInput]), ["", true]);
  };
  await ann.goto(`${base}/app/tasks`);
  const due = ann.getByLabel("Due", { exact: true });
  await ann.getByLabel("New follow-up").fill("Call Rita");
  await typeDate(ann, due);
  await ann.getByRole("button", { name: "Add", exact: true }).click();
  await wrong(ann, due, unfinished);
  assert.equal(await ann.getByLabel("New follow-up").inputValue(), "Call Rita");
  assert.equal(await ann.getByText("Task added.").count(), 0);
  assert.equal(await due.evaluate((el) => el.validity.badInput), true, "the typed date is still there");
  assert.equal((await api.pool.query("select 1 from public.tasks")).rowCount, 0);
  await shot(ann, "connection-4-date");
  await due.fill("2027-01-02T09:30");
  assert.equal(await due.getAttribute("aria-invalid"), null);
  await ann.getByRole("button", { name: "Add", exact: true }).click();
  await ann.getByText("Task added.").waitFor();
  const { rows: [task] } = await api.pool.query("select due_at from public.tasks where title = 'Call Rita'");
  assert(task.due_at, "saved with its date");
  step("a date without a time is not dropped: the form says what is missing");

  await ann.setViewportSize({ width: 390, height: 700 });
  await ann.goto(`${base}/app/jobs/new?by=hand`);
  await ann.getByRole("button", { name: "Save job" }).click();
  const title = ann.locator("form [name=title]");
  await wrong(ann, title, await ann.locator("[data-field-error]").first().textContent());
  assert(await title.evaluate((el) => { const { top, bottom } = el.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; }), "on the screen");
  await shot(ann, "connection-5-field");
  await ann.setViewportSize({ width: 1200, height: 900 });
  step("on a phone, a refused save leads to the field that is wrong");

  api.refuse((call) => call.startsWith("GET /rest/v1/contacts"));
  await ann.goto(`${base}/app/contacts/${contact}`);
  await ann.getByRole("heading", { name: "Something went wrong" }).waitFor();
  api.refuse(null);
  await ann.getByRole("button", { name: "Try again" }).click();
  await ann.getByRole("heading", { name: "Rita Recruiter" }).waitFor();
  step("'Try again' loads the page again");

  // The save arrives, but its answer does not.
  await ann.goto(`${base}/app/contacts/${contact}`);
  await ann.getByLabel("What happened").fill("Saved without an answer");
  await ann.route("**/*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await ann.getByRole("button", { name: "Log it" }).click();
  await ann.getByRole("alert").filter({ hasText: lost }).waitFor();
  assert.equal(await ann.getByLabel("What happened").inputValue(), "Saved without an answer");
  assert.equal((await saved()).filter((x) => x === "Saved without an answer").length, 1);
  await ann.unroute("**/*");
  step("when only the answer is lost, the message says that it may be saved already");

  await api.pool.query("insert into public.tasks (workspace_id, user_id, title) values ($1, $2, 'Tick me')", [workspace, uid]);
  await ann.goto(`${base}/app/tasks`);
  await ann.context().setOffline(true);
  await ann.getByRole("button", { name: 'Mark "Tick me" done' }).click();
  await ann.getByRole("alert").filter({ hasText: /^We couldn't reach COSIT\. Check whether it worked, then try again\.$/ }).waitFor();
  await ann.context().setOffline(false);
  const cat = await person();
  await cat.goto(`${base}/login`);
  await cat.getByLabel("Email").fill("ann@test.invalid");
  await cat.getByLabel("Password").fill("correct horse 1");
  await cat.context().setOffline(true);
  await cat.getByRole("button", { name: "Log in" }).click();
  await cat.getByRole("alert").filter({ hasText: /^We couldn't reach COSIT\. Try again\.$/ }).waitFor();
  assert.equal(await cat.getByLabel("Password").inputValue(), "correct horse 1");
  await cat.context().setOffline(false);
  step("buttons and the login form do not speak of saved text");

  const dan = await person();
  await dan.goto(`${base}/signup`);
  await signUp(dan, "Dan");
  await dan.getByRole("heading", { name: /^Welcome/ }).waitFor();
  await dan.context().clearCookies();
  await dan.goto(`${base}/forgot-password`);
  await dan.getByLabel("Email").fill("dan@test.invalid");
  await dan.getByRole("button", { name: "Send reset link" }).click();
  await dan.getByRole("status").waitFor();
  await dan.goto(api.emails.at(-1));
  await dan.getByLabel("New password", { exact: true }).fill("battery staple 2");
  await dan.getByLabel("Confirm new password").fill("battery staple 2");
  await dan.route("**/*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await dan.getByRole("button", { name: "Save new password" }).click();
  await dan.getByRole("alert").filter({ hasText: "We couldn't reach COSIT." }).waitFor();
  await dan.unroute("**/*");
  await dan.getByRole("button", { name: "Save new password" }).click();
  const used = dan.getByRole("alert").filter({ hasText: "This link is invalid, has expired or was already used." });
  await used.waitFor();
  assert.doesNotMatch(await used.textContent(), /has not been changed/);
  step("a second try at a new password does not claim that nothing changed");

  await ann.goto(`${base}/app/tasks`);
  await ann.getByLabel("New follow-up").fill("Call again");
  const when = ann.getByLabel("Due", { exact: true });
  await when.focus();
  await ann.keyboard.type("01022027");
  await ann.getByRole("button", { name: "Add", exact: true }).click();
  await ann.locator("[data-field-error]").waitFor();
  for (const key of ["Backspace", "ArrowRight", "Backspace", "ArrowRight", "Backspace"]) await ann.keyboard.press(key);
  assert.equal(await when.evaluate((el) => el.validity.badInput), false, "the date is cleared");
  await ann.getByLabel("New follow-up").focus();
  await ann.locator("[data-field-error]").waitFor({ state: "detached" });
  const { rows: [{ id: job }] } = await api.pool.query("insert into public.jobs (workspace_id, user_id, title) values ($1, $2, 'Analyst') returning id", [workspace, uid]);
  await ann.goto(`${base}/app/jobs/${job}`);
  await ann.getByText("Edit job details").click();
  const posted = ann.getByLabel("Date posted");
  const edit = ann.locator("form").filter({ has: posted }).getByRole("button", { name: "Save changes" });
  assert(await edit.isDisabled());
  await posted.focus();
  await ann.keyboard.type("0102");
  await ann.getByLabel("Where you found it").focus();
  await edit.click();
  await ann.locator("[data-field-error]").filter({ hasText: "Complete the date, or clear it" }).waitFor();
  step("a half-filled date is checked again when leaving the field, and counts as a change");

  await ann.goto(`${base}/app/contacts/${contact}`);
  await ann.getByLabel("What happened").fill("Third note");
  // A hidden value the server refuses. Added by hand, because React would restore one of its own.
  await ann.locator("form:has([name=summary])").evaluate((form) => {
    const broken = Object.assign(document.createElement("input"), { type: "hidden", name: "company_id", value: "broken" });
    form.append(broken);
  });
  await ann.getByRole("button", { name: "Log it" }).click();
  await ann.getByRole("alert").filter({ hasText: "Invalid selection" }).waitFor();
  assert.equal(await ann.getByLabel("What happened").inputValue(), "Third note");
  step("a problem with something that has no field in the form is shown below it");

  await ann.goto(`${base}/onboarding`);
  const acme = await create(ann, "My company", "Acme");
  await ann.goto(`${acme}/companies`);
  const company = ann.getByLabel("Name", { exact: true });
  await company.fill("Globex");
  await ann.context().setOffline(true);
  await ann.getByRole("button", { name: "Save company" }).click();
  await ann.getByRole("alert").filter({ hasText: lost }).waitFor();
  assert.equal(await company.inputValue(), "Globex");
  await ann.context().setOffline(false);
  await ann.getByRole("button", { name: "Save company" }).click();
  await ann.getByRole("heading", { name: "Globex", exact: true }).waitFor();
  await ann.goto(`${acme}/tasks`);
  await ann.getByLabel("New task").fill("Send invoice");
  await typeDate(ann, ann.locator("#task-due"));
  await ann.getByRole("button", { name: "Add task" }).click();
  await wrong(ann, ann.locator("#task-due"), unfinished);
  await ann.goto(`${acme}/companies`);
  await ann.getByText("Add a company").click();
  await ann.getByRole("button", { name: "Save company" }).click();
  await wrong(ann, company, await ann.locator("[data-field-error]").first().textContent());
  assert.equal(await ann.locator("form").getByRole("alert").count(), 1, "the message is shown once");
  step("the forms of a workspace do the same, and still lead to the new record");

  // The sign-in service has a problem while the database works.
  await ann.goto(`${base}/app/contacts/${contact}`);
  await ann.getByLabel("What happened").fill("Second note");
  for (const status of [503, 429]) try {
    api.authDown(status);
    await ann.getByRole("button", { name: "Log it" }).click();
    await ann.getByRole("alert").filter({ hasText: /Your text is still here.*Reference: \d+/ }).waitFor();
    assert.equal(await ann.getByLabel("What happened").inputValue(), "Second note");
    assert(!(await saved()).includes("Second note"), "nothing is saved for someone who could not be verified");

    const tab = await ann.context().newPage();
    await tab.goto(`${base}/app/contacts/${contact}`);
    await tab.getByRole("heading", { name: "This page could not load" }).waitFor();
    assert.equal(tab.url(), `${base}/app/contacts/${contact}`);
    assert.doesNotMatch(await tab.content(), /Rita/);
    await shot(tab, `connection-2-page-${status}`);

    const bob = await person();
    await bob.goto(`${base}/login`);
    await bob.getByLabel("Email").fill("ann@test.invalid");
    await bob.getByLabel("Password").fill("correct horse 1");
    await bob.getByRole("button", { name: "Log in" }).click();
    await bob.getByRole("alert").filter({ hasText: "Sign-in isn't working right now." }).waitFor();
    assert.equal(await bob.getByLabel("Email").inputValue(), "ann@test.invalid");
    await shot(bob, `connection-3-login-${status}`);
    assert.equal((await fetch(`${base}/api/health`)).status, 503);

    api.authDown(null);
    await bob.getByRole("button", { name: "Log in" }).click();
    await bob.waitForURL(/\/app/);
    await tab.getByRole("button", { name: "Try again" }).click();
    await tab.getByRole("heading", { name: "Rita Recruiter" }).waitFor();
    await tab.close();
  } finally {
    api.authDown(null);
  }
  await ann.getByRole("button", { name: "Log it" }).click();
  await ann.getByRole("listitem").filter({ hasText: "Second note" }).waitFor();
  const { rows } = await api.pool.query("select distinct code from public.app_errors where place = 'sign in' order by code");
  assert.deepEqual(rows.map((r) => r.code), ["AuthRetryableFetchError", "over_request_rate_limit"]);
  step("when sign-in is down, nobody is blamed or logged out, nothing is shown or saved unverified, and it is recorded");

  await ann.goto(`${base}/app/contacts/${contact}`);
  await ann.getByLabel("What happened").fill("Written before the session ended");
  await ann.context().clearCookies();
  await ann.getByRole("button", { name: "Log it" }).click();
  await ann.getByRole("alert").filter({ hasText: "Your text is still here." }).waitFor();
  assert.equal(await ann.getByLabel("What happened").inputValue(), "Written before the session ended");
  const second = await ann.context().newPage();
  await second.goto(`${base}/app`);
  await second.getByLabel("Email").fill("ann@test.invalid");
  await second.getByLabel("Password").fill("correct horse 1");
  await second.getByRole("button", { name: "Log in" }).click();
  await second.waitForURL(`${base}/app`);
  await second.close();
  await ann.getByRole("button", { name: "Log it" }).click();
  await ann.getByRole("listitem").filter({ hasText: "Written before the session ended" }).waitFor();
  assert.equal((await saved()).filter((x) => x === "Written before the session ended").length, 1);
  step("when the session ended, the text can be saved after logging in in another tab");

  api.authDown(503);
  try {
    await ann.goto(`${base}/privacy`);
    await ann.evaluate(() => {
      const form = Object.assign(document.createElement("form"), { method: "post", action: "/auth/signout" });
      document.body.append(form);
      form.submit();
    });
    await ann.waitForURL(`${base}/login`);
  } finally {
    api.authDown(null);
  }
  await ann.goto(`${base}/app`);
  await ann.waitForURL(/\/login/);
  step("logging out works on this computer even when sign-in is down");
}, { jobSearch: true });
