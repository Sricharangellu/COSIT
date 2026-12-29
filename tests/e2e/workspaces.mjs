// Workspaces: two companies, invitations, roles, switching and removal. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("Workspaces test", async ({ api, base, create, invite, person, shot, signUp, step }) => {
  const ann = await person();
  await ann.goto(`${base}/w/not-signed-in`);
  await ann.waitForURL(/\/login$/);
  step("signed-out visitors go to the login page");
  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
  assert.match(ann.url(), /\/app$/);
  step("a new account still opens the job search dashboard");
  await ann.getByRole("link", { name: "Workspaces" }).click();
  await ann.waitForURL(/\/w\//);
  const personal = ann.url();
  await ann.getByRole("heading", { name: "Personal", exact: true }).waitFor();
  assert.equal(await ann.getByRole("link", { name: "Team" }).count(), 0);
  step("everyone starts with a personal workspace, without a Team page");
  await ann.getByRole("link", { name: "New workspace" }).click();
  await ann.waitForURL(/onboarding/);
  assert.equal(await ann.getByLabel("Just me").count(), 0);
  await shot(ann, "1-create-workspace");
  const acme = await create(ann, "My company", "Acme Staffing");
  await ann.getByLabel("Workspace", { exact: true }).selectOption({ label: "Personal (personal)" });
  await ann.waitForURL(personal);
  await ann.goto(`${base}/workspaces`);
  await ann.waitForURL(personal);
  await ann.getByLabel("Workspace", { exact: true }).selectOption({ label: "Acme Staffing" });
  await ann.waitForURL(acme);
  step("create an organization, switch both ways, and reopen the last one used");

  await ann.getByRole("link", { name: "Team" }).click();
  await ann.waitForURL(`${acme}/team`);
  // A failed save keeps what was typed, whether the address is wrong or the database does not answer.
  const email = ann.getByLabel("Email", { exact: true });
  const role = ann.getByLabel("Role", { exact: true });
  await role.selectOption({ label: "Recruiter" });
  for (const [typed, refuse, message] of [
    ["rita@", null, /email/i],
    ["rita@test.invalid", (call) => call.startsWith("POST /rest/v1/rpc/invite_member"), /nothing was saved/],
  ]) {
    api.refuse(refuse);
    await email.fill(typed);
    await ann.getByRole("button", { name: "Create invitation link" }).click();
    await ann.locator("form").filter({ has: email }).locator("[data-field-error], [role=alert]").filter({ hasText: message }).waitFor();
    await ann.getByRole("button", { name: "Create invitation link" }).waitFor();
    assert.deepEqual([await email.inputValue(), await role.inputValue()], [typed, "recruiter"], "the form keeps what was typed");
  }
  api.refuse(null);
  step("an invitation that could not be saved keeps the email and the role");
  const link = await invite(ann, "rita@test.invalid", "Recruiter");
  assert.equal(await email.inputValue(), "", "ready for the next person");
  await email.fill("fred@");
  await ann.getByRole("button", { name: "Create invitation link" }).click();
  await ann.locator("[data-field-error]").filter({ hasText: /email/i }).waitFor();
  assert.equal(await ann.getByLabel("Invitation link").inputValue(), link, "a failed next invitation leaves the last link, which is shown only once");
  assert.match(link, /\/invite\/[0-9a-f]{64}$/);
  await shot(ann, "2-team-invitation");
  const rita = await person();
  await rita.goto(link);
  await rita.waitForURL(/login\?next=/);
  await rita.getByRole("link", { name: "Create a free account" }).click();
  await rita.waitForURL(/signup/);
  await signUp(rita, "Rita");
  await rita.getByRole("heading", { name: "Join Acme Staffing" }).waitFor();
  await shot(rita, "3-join");
  await rita.getByRole("button", { name: "Join workspace" }).click();
  await rita.waitForURL(acme);
  await rita.getByRole("link", { name: "Team" }).click();
  await rita.getByText("ann@test.invalid").waitFor();
  assert.equal(await rita.getByRole("button", { name: /Create invitation|Save role/ }).count(), 0);
  step("invite someone new: they sign up from the link, join as recruiter and cannot manage people");

  const omar = await person();
  await omar.goto(`${base}/signup`);
  await signUp(omar, "Omar");
  await omar.waitForURL(/\/app$/);
  await omar.goto(`${base}/onboarding`);
  await create(omar, "My company", "Other Co");
  for (const url of [acme, `${acme}/team`, `${acme}/settings`, personal]) {
    await omar.goto(url);
    await omar.getByRole("heading", { name: "Page not found" }).waitFor();
    assert(!/Acme|Ann/.test(await omar.content()), "nothing leaks into the page");
  }
  await rita.goto(personal);
  await rita.getByRole("heading", { name: "Page not found" }).waitFor();
  await omar.goto(link);
  await omar.getByRole("heading", { name: "This invitation is no longer valid" }).waitFor();
  step("another company cannot open the workspace, a colleague cannot open the personal one, a used link is refused");

  await ann.goto(`${acme}/team`);
  const finLink = await invite(ann, "fred@test.invalid", "Finance");
  await omar.goto(finLink);
  await omar.getByText("You are signed in as omar@test.invalid").waitFor();
  assert.equal(await omar.getByRole("button", { name: "Join workspace" }).count(), 0);
  await ann.getByRole("button", { name: "Cancel invitation" }).click();
  await ann.getByText("fred@test.invalid · Finance").waitFor({ state: "detached" });
  await omar.reload();
  await omar.getByRole("heading", { name: "This invitation is no longer valid" }).waitFor();
  step("a link for someone else is refused, and stops working when cancelled");

  await ann.getByLabel("Leave workspace").click();
  await ann.getByRole("button", { name: "Leave workspace" }).click();
  await ann.getByText("A workspace needs at least one owner").waitFor();
  await ann.getByLabel("Role for rita@test.invalid").selectOption({ label: "Admin" });
  await ann.getByRole("listitem").filter({ hasText: "rita@test.invalid" }).getByRole("button", { name: "Save role" }).click();
  await ann.getByText("Role saved.").waitFor();
  await rita.goto(`${acme}/team`);
  await rita.getByRole("button", { name: "Create invitation link" }).waitFor();
  assert.deepEqual(await rita.getByLabel("Role", { exact: true }).locator("option").allTextContents(), ["Recruiter", "Finance", "Member"]);
  step("the last owner cannot leave; a new admin can invite, but not add admins");

  await ann.goto(`${acme}/settings`);
  await ann.getByLabel("Name", { exact: true }).fill("Acme <b>Group</b>");
  await ann.getByRole("button", { name: "Save name" }).click();
  await ann.getByText("renamed the workspace from Acme Staffing to Acme <b>Group</b>").waitFor();
  await ann.getByText("changed rita@test.invalid from recruiter to admin").waitFor();
  await shot(ann, "4-settings");
  step("rename a workspace and see the change log");
  await ann.goto(`${acme}/team`);
  await ann.getByLabel("Remove rita@test.invalid").click();
  await ann.getByRole("button", { name: "Remove person" }).click();
  await ann.getByText("rita@test.invalid").waitFor({ state: "detached" });
  await rita.goto(`${acme}/team`);
  await rita.getByRole("heading", { name: "Page not found" }).waitFor();
  await rita.goto(`${base}/workspaces`);
  await rita.getByRole("heading", { name: "Personal", exact: true }).waitFor();
  step("a removed person loses access at once");

  await ann.setViewportSize({ width: 390, height: 800 });
  await ann.reload();
  assert(await ann.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");
  await shot(ann, "5-phone");
  await ann.getByRole("button", { name: "Log out" }).click();
  await ann.waitForURL(/\/login$/);
  await ann.getByLabel("Email").fill("ann@test.invalid");
  await ann.getByLabel("Password").fill("wrong password");
  await ann.getByRole("button", { name: "Log in" }).click();
  await ann.getByText("Email or password is incorrect.").waitFor();
  await ann.getByLabel("Email").fill("ann@test.invalid");
  await ann.getByLabel("Password").fill("correct horse 1");
  await ann.getByRole("button", { name: "Log in" }).click();
  await ann.waitForURL(/\/app$/);
  step("phone width, log out, wrong password, log in");
});
