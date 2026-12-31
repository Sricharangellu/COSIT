// Errors must arrive in the owner's list without anything personal, and /api/health must notice trouble. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

// Shows the Gmail card. The test never reaches Google: the stored token below cannot be read.
Object.assign(process.env, { GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test", GMAIL_TOKEN_KEY: Buffer.alloc(32, 1).toString("base64") });

await runInBrowser(
  "Monitoring test",
  async ({ api, base, person, shot, signUp, step }) => {
    const health = async () => {
      const res = await fetch(`${base}/api/health`);
      assert.equal(res.headers.get("cache-control"), "no-store");
      return [res.status, await res.text()];
    };
    const errors = async () => (await api.pool.query("select place, code, reference from public.app_errors order by id")).rows;
    /** Errors are recorded after the answer, so wait for them. */
    const recorded = async (count) => {
      for (let i = 0; ; i++) {
        const rows = await errors();
        if (rows.length >= count || i > 40) {
          assert.equal(rows.length, count, JSON.stringify(rows));
          return rows;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    assert.deepEqual(await health(), [200, '{"ok":true}']);
    step("the health address says yes, and nothing else");

    const ann = await person();
    await ann.goto(`${base}/signup`);
    await ann.getByLabel("Full name").fill("Ann Smith");
    await ann.getByLabel("Email").fill("unconfirmed@test.invalid");
    await ann.getByLabel("Password").fill("short");
    await ann.getByRole("button", { name: "Create free account" }).click();
    await ann.getByText("at least 8 characters", { exact: false }).last().waitFor();
    await ann.getByRole("button", { name: "Create free account" }).waitFor();
    assert.deepEqual([await ann.getByLabel("Full name").inputValue(), await ann.getByLabel("Email").inputValue()], ["Ann Smith", "unconfirmed@test.invalid"]);
    await shot(ann, "monitoring-1-signup");
    await ann.getByLabel("Password").fill("correct horse 1");
    await ann.getByRole("button", { name: "Create free account" }).click();
    await ann.getByRole("status").filter({ hasText: "Check your inbox" }).waitFor();
    step("a refused sign-up keeps what was typed, and an accepted one says to check the inbox");

    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
    const { rows: [{ id: workspace, uid }] } = await api.pool.query("select w.id, w.created_by as uid from public.workspaces w join auth.users u on u.id = w.created_by where u.email = 'ann@test.invalid'");
    const { rows: [{ id: contact }] } = await api.pool.query("insert into public.contacts (workspace_id, user_id, full_name, email) values ($1, $2, 'Rita Secret', 'rita@test.invalid') returning id", [workspace, uid]);
    assert.deepEqual(await errors(), []);

    // One error that nothing handled, on a page whose address contains an id, and one that an action handled.
    api.refuse((call) => call.startsWith("GET /rest/v1/contacts"));
    await ann.goto(`${base}/app/contacts/${contact}?note=rita@test.invalid`);
    const shown = (await ann.getByText("Reference for support:").textContent()).split(": ")[1];
    const [page] = await recorded(1);
    assert.equal(page.reference, shown, "the number on the page finds the error");
    assert.match(page.place, /^render \/app\/contacts\/\[id\]$/);
    api.refuse(null);
    await ann.goto(`${base}/app/contacts/${contact}`);
    api.refuse((call) => call.startsWith("DELETE"));
    await ann.getByText("Edit contact details").click();
    await ann.getByRole("button", { name: "Delete", exact: true }).last().click();
    await ann.locator("form").filter({ hasText: "Delete Rita Secret" }).getByRole("button", { name: "Delete" }).click();
    const text = await ann.getByRole("alert").filter({ hasText: "Nothing was deleted" }).textContent();
    const [, action] = await recorded(2);
    assert.deepEqual(action, { place: "personal records", code: "57014", reference: text.match(/Reference: ([0-9a-f]{8})/)[1] });
    assert.doesNotMatch(JSON.stringify(await errors()), /rita|secret|test\.invalid|refused by/i);
    assert(!JSON.stringify(await errors()).includes(contact));
    step("an error on a page and one in an action are recorded under the reference the person sees, without anything personal");

    assert.equal((await health())[0], 200);
    for (let i = 0; i < 8; i++) await api.pool.query("select public.record_error('export', '57014')");
    assert.deepEqual(await health(), [503, '{"ok":false}']);
    step("ten errors within two hours are an alarm");

    await api.pool.query("truncate public.app_errors");
    api.refuse(() => true);
    assert.deepEqual(await health(), [503, '{"ok":false}']);
    for (const path of ["/", "/login", "/privacy"]) assert.equal((await fetch(base + path)).status, 200, path);
    await ann.goto(`${base}/app/contacts`);
    await ann.getByRole("heading", { name: "Something went wrong" }).waitFor();
    api.refuse(null);
    step("without the database the check fails, and pages still answer");

    // As on a site whose database does not have this change yet.
    await api.pool.query("alter function public.record_error(text, text, text) rename to record_error_gone");
    await ann.goto(`${base}/app/contacts/${contact}`);
    api.refuse((call) => call.startsWith("DELETE"));
    await ann.getByText("Edit contact details").click();
    await ann.getByRole("button", { name: "Delete", exact: true }).last().click();
    await ann.locator("form").filter({ hasText: "Delete Rita Secret" }).getByRole("button", { name: "Delete" }).click();
    await ann.getByRole("alert").filter({ hasText: /Nothing was deleted.*Reference: [0-9a-f]{8}/ }).waitFor();
    api.refuse(null);
    await api.pool.query("alter function public.record_error_gone(text, text, text) rename to record_error");
    step("without the function in the database, nothing else breaks");

    await api.pool.query("insert into public.gmail_connections (user_id, google_email, refresh_token_enc) values ($1, 'ann@test.invalid', 'unreadable')", [uid]);
    await ann.goto(`${base}/app/settings`);
    await ann.getByRole("button", { name: "Disconnect" }).click();
    await ann.getByRole("button", { name: "Disconnect" }).click();
    await ann.getByText("Google didn't confirm it", { exact: false }).waitFor();
    assert.equal((await api.pool.query("select 1 from public.gmail_connections")).rowCount, 0);
    await shot(ann, "monitoring-2-gmail");
    step("disconnecting Gmail says when Google did not confirm");

    const below = await ann.request.get(`${base}/app/resumes/file/a/b`);
    assert.equal(below.status(), 404);
    assert.match(below.headers()["content-security-policy"] ?? "", /nonce-/);
    step("a 'Not found' page below the resume files has the usual security policy");
  },
  { companies: false, jobSearch: true },
);
