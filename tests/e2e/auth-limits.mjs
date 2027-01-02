// The limits on sign-in tries, with the key set as the owner does it. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { runInBrowser } from "./harness.mjs";

const AUTH_LIMIT_KEY = randomBytes(32).toString("base64");
const statement = execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/auth-limit-key.mjs", import.meta.url))], { encoding: "utf8", env: { ...process.env, AUTH_LIMIT_KEY } });

await runInBrowser(
  "Sign-in limits test",
  async ({ api, base, person, shot, signUp, step }) => {
    const join = async (name) => {
      const page = await person();
      await page.goto(`${base}/signup`);
      await signUp(page, name);
      await page.getByRole("heading", { name: /^Welcome/ }).waitFor();
    };
    const tries = async () => Number((await api.pool.query("select count(*) from public.auth_tries")).rows[0].count);
    const page = await person();
    const logIn = async (email, password) => {
      await page.goto(`${base}/login`);
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Log in" }).click();
    };
    const says = (text) => page.getByRole("alert").filter({ hasText: text }).waitFor();

    await join("Ann");
    await join("Bo");
    assert.equal(await tries(), 0);
    step("the key without the statement in the database changes nothing");

    await api.pool.query(statement);
    for (const email of ["ann@test.invalid", "nobody@test.invalid"]) {
      for (let i = 0; i < 10; i++) {
        await logIn(email, "wrong horse 1");
        await says("Email or password is incorrect.");
      }
      await logIn(email, email.startsWith("ann") ? "correct horse 1" : "wrong horse 1");
      await says("Too many tries. Wait about 15 minutes, then try again.");
    }
    await shot(page, "auth-limits");
    step("the eleventh try is refused, also with the right password, and says the same for an email without an account");

    await logIn("bo@test.invalid", "correct horse 1");
    await page.waitForURL(`${base}/app`);
    step("someone else on the same connection still gets in");

    await page.context().clearCookies();
    api.refuse((call) => call.startsWith("POST /rest/v1/rpc/take_auth_try"));
    await logIn("ann@test.invalid", "correct horse 1");
    await page.waitForURL(`${base}/app`);
    api.refuse(null);
    step("people still get in when the tries cannot be counted");
  },
  { companies: false, settings: { AUTH_LIMIT_KEY, COSIT_ENV: "local" } },
);
