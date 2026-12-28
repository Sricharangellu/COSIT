// Contact export: everything the person has, and nothing else. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("Export test", async ({ api, base, create, person, signUp, step }) => {
  const signedOut = await person();
  await signedOut.goto(`${base}/app/contacts/export`);
  await signedOut.waitForURL(/\/login/);
  step("signed-out visitors go to the login page");

  const join = async (name) => {
    const page = await person();
    await page.goto(`${base}/signup`);
    await signUp(page, name);
    await page.getByRole("heading", { name: /^Welcome/ }).waitFor();
    return page;
  };
  const ann = await join("Ann");
  const bob = await join("Bob");
  await ann.goto(`${base}/app/contacts`);
  assert.equal(await ann.getByRole("link", { name: "Export all" }).count(), 0);
  await ann.goto(`${base}/onboarding`);
  const acme = (await create(ann, "My company", "Acme")).split("/w/")[1];

  const id = async (name) => (await api.pool.query("select id from auth.users where email = $1", [`${name}@test.invalid`])).rows[0].id;
  const [annId, bobId] = [await id("ann"), await id("bob")];
  const add = (user, workspace, prefix, count) =>
    api.pool.query(
      `insert into public.contacts (user_id, workspace_id, full_name, phone)
       select $1::uuid, coalesce($2::uuid, (select id from public.workspaces where type = 'personal' and created_by = $1::uuid)),
              $3 || lpad(n::text, 4, '0'), '+1 555 010 ' || lpad(n::text, 4, '0') from generate_series(1, $4::int) n`,
      [user, workspace, prefix, count],
    );
  await add(annId, null, "Mine ", 2345);
  await add(annId, acme, "Company ", 3);
  await add(bobId, null, "Bob ", 2);

  const download = async (page) => {
    await page.goto(`${base}/app/contacts`);
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export all" }).click()]);
    assert.equal(file.suggestedFilename(), "cosit-contacts.csv");
    return (await readFile(await file.path(), "utf8")).split("\r\n");
  };
  const mine = await download(ann);
  assert.equal(mine[0], '\uFEFF"Name","Company","Title","Email","Phone","LinkedIn","Type","Source","Tags","Notes"');
  assert.equal(mine.length, 2346);
  assert.equal(new Set(mine).size, 2346);
  assert(mine.slice(1).every((row) => row.startsWith('"Mine ')));
  assert(mine[1].includes('"+1 555 010 0001"'));
  step("all 2,345 personal contacts, each once, and none from the company");
  assert.deepEqual((await download(bob)).slice(1).map((row) => row.slice(1, 9)), ["Bob 0001", "Bob 0002"]);
  step("another person gets only their own");
});
