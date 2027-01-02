// Changing the password and signing out other devices, with two devices of one person. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("Account test", async ({ api, base, person, shot, signUp, step }) => {
  const original = "correct horse 1";
  const laptop = await person();
  await laptop.goto(`${base}/signup`);
  await signUp(laptop, "Ann");
  await laptop.waitForURL(/\/app/);
  const bob = await person();
  await bob.goto(`${base}/signup`);
  await signUp(bob, "Bob");
  await bob.waitForURL(/\/app/);

  const logIn = async (page, password) => {
    await page.goto(`${base}/login`);
    await page.getByLabel("Email").fill("ann@test.invalid");
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Log in" }).click();
  };
  const phone = await person();
  await phone.setViewportSize({ width: 375, height: 800 });
  const phoneIn = async (password) => {
    await logIn(phone, password);
    await phone.waitForURL(/\/app/);
  };
  const profile = async (page) => {
    await page.goto(`${base}/app/settings`);
    await page.getByRole("heading", { name: "Settings", exact: true }).waitFor();
  };
  const loggedOut = async (page) => {
    await page.goto(`${base}/app/settings`);
    await page.waitForURL(/\/login/);
  };
  const change = async (current, next, confirm = next) => {
    await laptop.getByLabel("Current password").fill(current);
    await laptop.getByLabel("New password", { exact: true }).fill(next);
    await laptop.getByLabel("Confirm new password").fill(confirm);
    await laptop.getByLabel("Confirm new password").press("Enter");
  };

  await phoneIn(original);
  await phone.locator("summary", { hasText: "Menu" }).click();
  await phone.getByRole("button", { name: "Log out" }).click();
  await phone.waitForURL(/\/login/);
  await profile(laptop);
  step("Log out ends only the device it was used on");

  await phoneIn(original);
  await change("a wrong guess", "battery staple 2");
  await laptop.getByText("That isn't your current password.").first().waitFor();
  assert.equal(await laptop.getByLabel("New password", { exact: true }).inputValue(), "battery staple 2");
  await change(original, "battery staple 2", "battery staple 3");
  await laptop.getByText("Passwords don't match").first().waitFor();
  await profile(phone);
  step("a wrong current password or a typing mistake changes nothing and signs nobody out");

  await change(original, "battery staple 2");
  await laptop.getByText("Password changed. Your other devices are signed out.").waitFor();
  assert.equal(await laptop.getByLabel("Current password").inputValue(), "");
  await loggedOut(phone);
  await profile(laptop);
  await logIn(phone, original);
  await phone.getByText("Email or password is incorrect.").waitFor();
  step("a changed password signs out the phone, keeps the laptop, and the old password stops working");

  await phoneIn("battery staple 2");
  await profile(phone);
  assert(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "nothing sticks out at phone width");
  await shot(phone, "account-phone");
  await laptop.getByRole("button", { name: "Sign out other devices" }).click();
  await laptop.getByRole("button", { name: "Cancel" }).click();
  await profile(phone);
  await laptop.getByRole("button", { name: "Sign out other devices" }).click();
  await laptop.getByText("Sign out all your other devices?").waitFor();
  await laptop.getByRole("button", { name: "Sign out other devices" }).click();
  await laptop.getByText("Your other devices are signed out.").waitFor();
  await shot(laptop, "account");
  await loggedOut(phone);
  await profile(laptop);
  await profile(bob);
  step("signing out other devices asks first, ends the phone, and keeps the laptop and other people");

  // ---------- deleting the account ----------
  const db = api.pool;
  const count = async (text, values = ["ann@test.invalid"]) => Number((await db.query(text, values)).rows[0].count);
  const ANN = "select count(*) from auth.users where email = $1";
  await db.query("insert into companies (user_id, workspace_id, name) select u.id, w.id, 'Theirs' from auth.users u join workspaces w on w.created_by = u.id where u.email = any ($1)", [["ann@test.invalid", "bob@test.invalid"]]);
  const openCard = async (page) => {
    await profile(page);
    await page.locator("summary", { hasText: "Delete my account" }).click();
  };
  const remove = async (page, password) => {
    await page.getByLabel("Your password").fill(password);
    await page.getByRole("button", { name: "Delete my account" }).click();
  };
  await phoneIn("battery staple 2");
  await openCard(phone);
  assert(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the open card fits a phone");
  await remove(phone, "battery staple 2");
  await phone.getByText("Tick the box to confirm").waitFor();
  await shot(phone, "account-delete-phone");
  await phone.getByLabel("I understand").check();
  await remove(phone, "a wrong guess");
  await phone.getByText("That isn't your password.").first().waitFor();
  assert.equal(await count(ANN), 1);
  step("deleting needs the tick and the right password");

  await db.query("with company as (insert into workspaces (type, name) values ('organization', 'Company') returning id) insert into audit_logs (workspace_id, actor_id, action) select company.id, u.id, 'member.left' from company, auth.users u where u.email = $1", ["ann@test.invalid"]);
  await remove(phone, "battery staple 2");
  await phone.getByText(/Nothing was deleted\. This account belongs/).waitFor();
  assert.equal(await count(ANN), 1);
  await db.query("delete from workspaces where type = 'organization'");
  step("someone who was in a company is sent to support, and nothing is deleted");

  await openCard(laptop);
  await laptop.getByLabel("I understand").check();
  const other = await laptop.context().newPage();
  await other.goto(`${base}/privacy#deleting-your-account`);
  await other.getByText("You can delete your account yourself").waitFor();
  await remove(phone, "battery staple 2");
  await phone.waitForURL(/\/login\?deleted=1/);
  await phone.getByText("If you just deleted your account, it is gone").waitFor();
  await shot(phone, "account-deleted");
  assert.equal(await count(ANN), 0);
  assert.equal(await count("select count(*) from companies c join workspaces w on w.id = c.workspace_id where c.name = 'Theirs'", []), 1);
  await remove(laptop, "battery staple 2");
  await laptop.getByText("Your account may already be deleted. Reload this page").waitFor();
  await loggedOut(laptop);
  await loggedOut(phone);
  await logIn(phone, "battery staple 2");
  await phone.getByText("Email or password is incorrect.").waitFor();
  await profile(bob);
  step("the account and its records are gone on all devices, and other people keep theirs");
});
