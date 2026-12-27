// A database call that fails must never look like an empty list or like "saved". How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser(
  "Failure test",
  async ({ api, base, person, shot, signUp, step }) => {
    const ann = await person();
    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
    const { rows } = await api.pool.query("select created_by as id, id as workspace from public.workspaces");
    const insert = async (table, values) => {
      const all = { ...values, user_id: rows[0].id, workspace_id: rows[0].workspace };
      const names = Object.keys(all);
      return (await api.pool.query(`insert into public.${table} (${names}) values (${names.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(all))).rows[0].id;
    };
    const company = await insert("companies", { name: "Vendor A", kind: "vendor" });
    const contact = await insert("contacts", { full_name: "Rita", company_id: company });
    const job = await insert("jobs", { title: "BI Developer", end_client_id: company });
    const submission = await insert("submissions", { job_id: job, vendor_id: company, status: "submitted", submitted_at: "2026-01-02T10:00:00Z" });
    const task = await insert("tasks", { title: "Call Rita", contact_id: contact });
    const activity = await insert("activities", { kind: "note", summary: "Talked", contact_id: contact });

    // Every read of every page, refused one at a time.
    let refused = 0;
    const paths = ["/app", "/app/jobs", "/app/jobs/new", `/app/jobs/${job}`, "/app/pipeline", "/app/tasks", "/app/contacts", `/app/contacts/${contact}`, "/app/companies", `/app/companies/${company}`, "/app/settings"];
    for (const path of paths) {
      api.refuse(null);
      api.calls.length = 0;
      await (await ann.request.get(base + path)).body();
      const reads = [...new Set(api.calls)];
      assert(reads.length > 0, `${path} reads the database`);
      for (const read of reads) {
        // Some reads contain the current time, so compare them without their values.
        const shape = (call) => decodeURIComponent(call).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "");
        api.refuse((call) => shape(call) === shape(read));
        await ann.goto(base + path);
        await ann.getByRole("heading", { name: "Something went wrong" }).waitFor().catch(() => assert.fail(`${path} hides that this failed: ${read}`));
        refused++;
      }
    }
    api.refuse(null);
    await shot(ann, "failures-1-page");
    step(`${refused} reads on ${paths.length} pages: each one that fails shows the error page`);

    for (const path of ["/app/contacts/not-an-id", "/app/jobs/00000000-0000-4000-8000-000000000000"]) {
      await ann.goto(base + path);
      await ann.getByRole("heading", { name: "Not found" }).waitFor();
    }
    step("a record that does not exist is still 'not found'");

    // Every button that saves or deletes at once.
    const alert = (text) => ann.getByRole("alert").filter({ hasText: text }).waitFor();
    const exists = async (table, id) => (await api.pool.query(`select 1 from public.${table} where id = $1`, [id])).rowCount === 1;
    for (const [path, button, table, id] of [
      [`/app/contacts/${contact}`, "Delete this entry?", "activities", activity],
      [`/app/contacts/${contact}`, "Delete Rita", "contacts", contact],
      ["/app/tasks", "Delete this task?", "tasks", task],
      [`/app/jobs/${job}`, "Remove this submission?", "submissions", submission],
      [`/app/jobs/${job}`, "Delete this job", "jobs", job],
      [`/app/companies/${company}`, "Delete Vendor A", "companies", company],
    ]) {
      const press = async () => {
        await ann.goto(base + path);
        if (table === "submissions") await ann.getByText("Edit submission").click();
        const name = { submissions: "Remove submission", jobs: "Delete job", tasks: 'Delete "Call Rita"' }[table] ?? "Delete";
        const buttons = ann.getByRole("button", { name, exact: true });
        await (table === "activities" ? buttons.last() : buttons.first()).click();
        await ann.locator("form").filter({ hasText: button }).getByRole("button", { name: /^(Delete|Remove)/ }).click();
      };
      api.refuse((call) => call.startsWith("DELETE"));
      await press();
      await alert(/Nothing was deleted\. .*Reference: [0-9a-f]{8}/);
      assert(await exists(table, id), `${table}: still there`);
      if (table === "tasks") await shot(ann, "failures-2-task");
      if (table === "contacts") await shot(ann, "failures-3-contact");
    }
    step("a refused delete says that nothing was deleted, for all six kinds of records");

    api.refuse((call) => call.startsWith("PATCH"));
    await ann.goto(`${base}/app/tasks`);
    await ann.getByRole("button", { name: 'Mark "Call Rita" done' }).click();
    await alert(/Nothing was saved/);
    await ann.setViewportSize({ width: 390, height: 800 });
    const [name, message] = [await ann.getByText("Call Rita", { exact: true }).boundingBox(), await ann.getByRole("alert").filter({ hasText: "Nothing was saved" }).boundingBox()];
    assert(name.width > 50 && message.y >= name.y + name.height, "on a phone, the message is below the task's name");
    await shot(ann, "failures-4-tick");
    await ann.setViewportSize({ width: 1200, height: 900 });
    for (const [path, label] of [[`/app/jobs/${job}`, "Change status"], ["/app/pipeline", "Move to"]]) {
      // Refused while reading the old date, then while saving.
      for (const method of ["GET /rest/v1/submissions?select=submitted_at", "PATCH"]) {
        api.refuse(null);
        await ann.goto(base + path);
        api.refuse((call) => call.startsWith(method));
        await ann.getByLabel(label).selectOption("interviewing");
        await alert(/Nothing was saved/);
        assert.equal(await ann.getByLabel(label).inputValue(), "submitted", "the list shows the saved status again");
      }
    }
    await shot(ann, "failures-5-pipeline");
    api.refuse((call) => call.startsWith("GET /rest/v1/submissions?select=submitted_at"));
    await ann.goto(`${base}/app/jobs/${job}`);
    await ann.getByText("Edit submission").click();
    await ann.getByLabel("Next step").first().fill("Call on Monday");
    await ann.getByRole("button", { name: "Save submission" }).click();
    await alert(/Something went wrong saving that/);
    assert.equal(await ann.getByLabel("Next step").first().inputValue(), "Call on Monday", "the typed text stays");
    const row = (await api.pool.query("select status, next_step, submitted_at from public.submissions")).rows[0];
    assert.deepEqual([row.status, row.next_step, row.submitted_at.toISOString()], ["submitted", null, "2026-01-02T10:00:00.000Z"]);
    step("a refused status, tick or edit says so, shows the saved value again and keeps the date");

    // And with the database back, the same buttons work.
    api.refuse(null);
    await ann.goto(`${base}/app/jobs/${job}`);
    await ann.getByLabel("Change status").selectOption("interviewing");
    await ann.getByText("Interviewing", { exact: true }).first().waitFor();
    assert.equal((await api.pool.query("select submitted_at from public.submissions")).rows[0].submitted_at.toISOString(), "2026-01-02T10:00:00.000Z");
    await ann.goto(`${base}/app/tasks`);
    await ann.getByRole("button", { name: 'Mark "Call Rita" done' }).click();
    await ann.getByRole("button", { name: 'Mark "Call Rita" not done' }).waitFor();
    await ann.goto(`${base}/app/jobs/${job}`);
    await ann.getByRole("button", { name: "Delete job" }).click();
    await ann.getByRole("button", { name: "Delete job" }).click();
    await ann.waitForURL(`${base}/app/jobs`);
    assert(!(await exists("jobs", job)));
    step("with the database back, the same buttons work");
  },
  { companies: false },
);
