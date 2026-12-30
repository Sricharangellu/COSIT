// Changing the password and signing out other devices, with two devices of one person. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("Account test", async ({ base, person, shot, signUp, step }) => {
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
});
