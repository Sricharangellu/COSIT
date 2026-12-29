// Password reset by email, from asking for the link to logging in again. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("Password reset test", async ({ api, base, create, person, shot, signUp, step }) => {
  const original = "correct horse 1";
  const ann = await person();
  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
  await ann.goto(`${base}/onboarding`);
  const acme = await create(ann, "My company", "Acme");

  const ask = async (page, email = "ann@test.invalid") => {
    await page.goto(`${base}/login`);
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await page.waitForURL(`${base}/forgot-password`); // the login page has an Email field too
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    const message = await page.getByRole("status").textContent();
    return { message, link: api.emails.at(-1) };
  };
  const save = async (page, password, confirm = password) => {
    await page.getByLabel("New password", { exact: true }).fill(password);
    await page.getByLabel("Confirm new password").fill(confirm);
    await page.getByRole("button", { name: "Save new password" }).click();
  };
  const logIn = async (page, password) => {
    await page.goto(`${base}/login`);
    await page.getByLabel("Email").fill("ann@test.invalid");
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Log in" }).click();
  };
  const refused = async (page) => {
    await page.getByText("invalid, has expired or was already used").waitFor();
    assert.equal(await page.getByLabel("New password", { exact: true }).count(), 0);
    await page.getByRole("link", { name: "Request a new link" }).waitFor();
  };

  const asking = await person();
  const { message, link } = await ask(asking);
  assert.equal((await ask(await person(), "nobody@test.invalid")).message, message);
  assert.equal(api.emails.length, 1);
  await ann.goto(acme);
  await ann.getByRole("heading", { name: "Acme", exact: true }).waitFor();
  step("asking sends one link, does not reveal who has an account, and logs nobody out");

  const other = await person();
  await other.goto(link);
  await other.getByLabel("Confirm new password").waitFor();
  assert.equal(other.url(), `${base}/reset-password`);
  assert.deepEqual(await other.context().cookies(), []);
  await shot(other, "reset-password");
  step("the link opens in another browser, without logging in or leaving tokens in the address");

  await save(other, "battery staple 2", "battery staple 3");
  await other.getByText("Passwords don't match").first().waitFor();
  await save(other, "battery staple 2");
  await other.getByText("Your password has been changed").waitFor();
  await other.getByRole("link", { name: "Log in" }).click();
  await other.waitForURL(`${base}/login`);
  step("a mistake can be corrected, then the password is saved");

  await ann.goto(acme);
  await ann.waitForURL(/\/login/);
  await logIn(other, original);
  await other.getByText("Email or password is incorrect.").waitFor();
  await logIn(other, "battery staple 2");
  await other.waitForURL(/\/app/);
  await other.goto(acme);
  await other.getByRole("heading", { name: "Acme", exact: true }).waitFor();
  step("other devices are logged out, only the new password works, and the workspace is still there");

  const again = await person();
  await again.goto(link);
  await refused(again);
  await again.getByRole("link", { name: "Request a new link" }).click();
  await again.getByRole("button", { name: "Send reset link" }).waitFor();
  await again.goto(`${base}/reset-password`);
  await refused(again);
  const late = await ask(again);
  api.expireLinks();
  await again.goto(late.link);
  await refused(again);
  step("used, missing and expired links are refused and lead to a new one");

  const same = await person();
  await same.goto((await ask(same)).link);
  await save(same, "third password 3");
  await same.getByText("Your password has been changed").waitFor();
  await logIn(same, "third password 3");
  await same.waitForURL(/\/app/);
  step("it also works in the browser that asked");
});
