// A database call that fails must never look like an empty list or like "saved". How to run: see harness.mjs.
import assert from "node:assert/strict";
import { moveTo, runInBrowser } from "./harness.mjs";

// These reads fill one part of a page. When one fails, the rest of the page stays and that part says so, in exactly these words.
const PARTS = [[/\/submission_list\?.*end_client_id=in\./, "We couldn't load what was sent to this client before."]];

/** Opens each page once per database call it makes, with that one call refused. Each time the error page, or the message of that part, must appear. */
async function refuseEveryRead({ api, base, page, paths }) {
  let refused = 0;
  // Some reads contain the current time, so compare them without their values.
  const shape = (call) => decodeURIComponent(call).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "");
  for (const path of paths) {
    api.refuse(null);
    // A page that stays open loads its links ahead. Those reads do not belong to the next page.
    await page.waitForLoadState("networkidle");
    await page.goto("about:blank");
    api.calls.length = 0;
    await (await page.request.get(base + path)).body();
    const reads = new Set(api.calls.map(shape));
    assert(reads.size > 0, `${path} reads the database`);
    for (const read of reads) {
      api.refuse((call) => shape(call) === read);
      await page.goto(base + path);
      const part = PARTS.find(([call]) => call.test(read));
      const message = part ? page.getByRole("alert").filter({ hasText: part[1] }) : page.getByRole("heading", { name: "Something went wrong" });
      await message.waitFor().catch(() => assert.fail(`${path} hides that this failed: ${read}`));
      refused++;
    }
  }
  api.refuse(null);
  return refused;
}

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
    // A sent submission and its job stay on record, so deleting needs one that was not sent.
    const draftJob = await insert("jobs", { title: "Data Analyst", end_client_id: company });
    const draft = await insert("submissions", { job_id: draftJob, vendor_id: company, status: "prospect" });
    const unused = await insert("companies", { name: "Vendor B", kind: "vendor" }); // Vendor A sent a submission, so it stays
    const task = await insert("tasks", { title: "Call Rita", contact_id: contact });
    const activity = await insert("activities", { kind: "note", summary: "Talked", contact_id: contact });

    const paths = ["/app", "/app/jobs", "/app/jobs/new", `/app/jobs/${job}`, "/app/submissions", "/app/submissions?stage=in:submitted", "/app/pipeline", "/app/tasks", "/app/contacts", `/app/contacts/${contact}`, "/app/companies", `/app/companies/${company}`, "/app/settings"];
    const refused = await refuseEveryRead({ api, base, page: ann, paths });
    await shot(ann, "failures-1-page");
    step(`${refused} reads on ${paths.length} pages: each one that fails is shown`);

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
      [`/app/submissions/${draft}`, "Remove this submission?", "submissions", draft],
      [`/app/jobs/${draftJob}`, "Delete this job", "jobs", draftJob],
      [`/app/companies/${unused}`, "Delete Vendor B", "companies", unused],
    ]) {
      const press = async () => {
        await ann.goto(base + path);
        const details = { submissions: "Edit submission", contacts: "Edit contact details", companies: "Edit company details" }[table];
        if (details) await ann.getByText(details).click();
        const name = { submissions: "Remove submission", jobs: "Delete job", tasks: 'Delete "Call Rita"' }[table] ?? "Delete";
        const buttons = ann.getByRole("button", { name, exact: true });
        await buttons.last().click();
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
    for (const [path, place] of [[`/app/jobs/${job}`, ann.locator("main")], ["/app/pipeline", ann.locator(`#card-${submission}`)]]) {
      // Refused while reading what is saved now, then while saving.
      for (const method of ["GET /rest/v1/submissions?select=", "PATCH"]) {
        api.refuse(null);
        await ann.goto(base + path);
        api.refuse((call) => call.startsWith(method));
        await moveTo(place, "interview");
        await alert(/Nothing was saved/);
        assert.equal((await api.pool.query("select status from public.submissions where id = $1", [submission])).rows[0].status, "submitted");
        if (path === "/app/pipeline") assert.equal(await ann.locator('section[data-column="submitted"]').locator(`#card-${submission}`).count(), 1, "the card is where it was");
      }
    }
    await shot(ann, "failures-5-pipeline");
    api.refuse((call) => call.startsWith("GET /rest/v1/submissions?select=submitted_at"));
    await ann.goto(`${base}/app/submissions/${submission}`);
    await ann.getByText("Edit submission").click();
    const nextStep = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Save submission" }) }).getByLabel("Next step");
    await nextStep.fill("Call on Monday");
    await ann.getByRole("button", { name: "Save submission" }).click();
    await alert(/Something went wrong saving that/);
    assert.equal(await nextStep.inputValue(), "Call on Monday", "the typed text stays");
    const row = (await api.pool.query("select status, next_step, submitted_at from public.submissions where id = $1", [submission])).rows[0];
    assert.deepEqual([row.status, row.next_step, row.submitted_at.toISOString()], ["submitted", null, "2026-01-02T10:00:00.000Z"]);
    step("a refused status, tick or edit says so, shows the saved value again and keeps the date");

    // A tab opened before the submission was sent still holds "Prospect". Saving it must not clear the date sent.
    api.refuse(null);
    const racedJob = await insert("jobs", { title: "Sent elsewhere" });
    const raced = await insert("submissions", { job_id: racedJob, vendor_id: company, status: "prospect", notes: "Old notes" });
    const racedRow = async () => (await api.pool.query("select status, submitted_at, next_step, vendor_id, rtr, rate_unit, notes from public.submissions where id = $1", [raced])).rows[0];
    // Through a link, not by its address: only then does React fill the fields so that the browser takes them for edited.
    await ann.goto(`${base}/app/jobs`);
    await ann.getByRole("link", { name: "Sent elsewhere" }).first().click();
    await ann.waitForURL(`${base}/app/jobs/${racedJob}`);
    await ann.getByRole("link", { name: /^Open submission/ }).click();
    await ann.waitForURL((url) => url.pathname === `/app/submissions/${raced}`);
    await ann.getByText("Edit submission").click();
    const old = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Save submission" }) });
    await old.getByLabel("Next step").fill("Call on Friday");
    await old.getByLabel("Per", { exact: true }).selectOption("annual");
    const other = await insert("companies", { name: "Vendor C", kind: "vendor" });
    await api.pool.query("update public.submissions set status = 'submitted', submitted_at = '2026-01-02T10:00:00Z', vendor_id = $2, rtr = 'signed', notes = 'New notes' where id = $1", [raced, other]);
    await old.getByRole("button", { name: "Save submission" }).click();
    await alert(/Nothing was saved: the status changed to Submitted/);
    assert.equal(await old.getByLabel("Next step").inputValue(), "Call on Friday", "the typed text stays");
    const shown = await Promise.all(["Status", "Vendor", "Right to represent (RTR)", "Notes", "Per"].map((label) => old.getByLabel(label, { exact: true }).inputValue()));
    assert.deepEqual(shown, ["submitted", other, "signed", "New notes", "annual"], "the form shows what the other tab saved, and keeps a choice nobody else changed");
    assert.deepEqual([(await racedRow()).status, (await racedRow()).next_step, (await racedRow()).submitted_at.toISOString()], ["submitted", null, "2026-01-02T10:00:00.000Z"]);
    await old.getByRole("button", { name: "Save submission" }).click();
    await old.getByText("Saved.").waitFor();
    const { submitted_at: sentAt, ...kept } = await racedRow();
    assert.equal(sentAt.toISOString(), "2026-01-02T10:00:00.000Z");
    assert.deepEqual(kept, { status: "submitted", next_step: "Call on Friday", vendor_id: other, rtr: "signed", rate_unit: "annual", notes: "New notes" }, "the second save keeps the other tab's changes");
    await old.getByLabel("Status", { exact: true }).selectOption("prospect");
    await old.getByRole("button", { name: "Save submission" }).click();
    await ann.getByRole("button", { name: "Remove submission" }).waitFor();
    assert.deepEqual([(await racedRow()).status, (await racedRow()).submitted_at], ["prospect", null]);
    step("an old edit form cannot undo that a submission was sent, and a fresh one still can");

    const deleteVendor = async (id, name) => {
      await ann.goto(`${base}/app/companies/${id}`);
      await ann.getByText("Edit company details").click();
      await ann.getByRole("button", { name: "Delete", exact: true }).last().click();
      await ann.locator("form").filter({ hasText: `Delete ${name}?` }).getByRole("button", { name: "Delete", exact: true }).click();
    };
    await ann.goto(`${base}/app/companies/${company}`);
    await ann.getByText("Edit company details").click();
    await ann.getByText("This is the vendor of a submission that was sent, so it cannot be deleted. Archive it instead.").waitFor();
    assert.equal(await ann.getByRole("button", { name: "Delete", exact: true }).count(), 0);
    assert(await exists("companies", company));
    // One unsent submission through Vendor B, on a job that also has a direct application.
    await api.pool.query("update public.submissions set vendor_id = $2 where id = $1", [raced, unused]);
    const direct = await insert("submissions", { job_id: racedJob, status: "prospect" });
    await deleteVendor(unused, "Vendor B");
    await alert(/a direct application and also an unsent submission/);
    assert.equal((await racedRow()).vendor_id, unused, "nothing changed");
    await api.pool.query("delete from public.submissions where id = $1", [direct]);
    await deleteVendor(unused, "Vendor B");
    await ann.waitForURL(`${base}/app/companies`);
    assert.equal((await racedRow()).vendor_id, null);
    step("a vendor with a sent submission stays, and a clash with a direct application is explained");

    // Deleted in another tab while the edit form is open: that must not look like saved.
    api.refuse(null);
    const gone = await insert("contacts", { full_name: "Gone Soon" });
    await ann.goto(`${base}/app/contacts/${gone}`);
    await ann.getByText("Edit contact").click();
    const edit = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Save changes" }) });
    await edit.getByLabel("Name", { exact: true }).fill("Typed name");
    await api.pool.query("delete from public.contacts where id = $1", [gone]);
    await edit.getByRole("button", { name: "Save changes" }).click();
    await alert(/That no longer exists/);
    assert.equal(await edit.getByLabel("Name", { exact: true }).inputValue(), "Typed name");
    step("an edit of a record that is gone says so and keeps the typed text");

    // And with the database back, the same buttons work.
    api.refuse(null);
    await ann.goto(`${base}/app/jobs/${job}`);
    await moveTo(ann.locator("main"), "interview");
    await ann.getByText("Interview", { exact: true }).first().waitFor();
    assert.equal((await api.pool.query("select submitted_at from public.submissions where id = $1", [submission])).rows[0].submitted_at.toISOString(), "2026-01-02T10:00:00.000Z");
    await ann.goto(`${base}/app/tasks`);
    await ann.getByRole("button", { name: 'Mark "Call Rita" done' }).click();
    await ann.getByRole("button", { name: 'Mark "Call Rita" not done' }).waitFor();
    await ann.goto(`${base}/app/jobs/${draftJob}`);
    await ann.getByRole("button", { name: "Delete job" }).click();
    await ann.getByRole("button", { name: "Delete job" }).click();
    await ann.waitForURL(`${base}/app/jobs`);
    assert(!(await exists("jobs", draftJob)));
    step("with the database back, the same buttons work");
  },
  { companies: false },
);

await runInBrowser(
  "Failure test, job search",
  async ({ api, base, person, shot, signUp, step }) => {
    const ann = await person();
    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
    const sql = async (text, values) => (await api.pool.query(text, values)).rows;
    const [{ ws, uid }] = await sql("select id as ws, created_by as uid from public.workspaces");
    const [{ id: company }] = await sql("insert into public.companies (workspace_id, user_id, name, kind) values ($1, $2, 'Vendor A', 'vendor') returning id", [ws, uid]);
    const [{ id: job }] = await sql("insert into public.jobs (workspace_id, user_id, title, end_client_id, skills) values ($1, $2, 'BI Developer', $3, '{SQL}') returning id", [ws, uid, company]);
    const [{ id: applied }] = await sql("insert into public.jobs (workspace_id, user_id, title) values ($1, $2, 'Data Engineer') returning id", [ws, uid]);
    await sql("insert into public.submissions (workspace_id, user_id, job_id, vendor_id, status, submitted_at, follow_up_on) values ($1, $2, $3, $4, 'submitted', now() - interval '9 days', current_date - 1)", [ws, uid, applied, company]);
    await sql("insert into public.tasks (workspace_id, user_id, title, due_at) values ($1, $2, 'Call Rita', now() - interval '2 days')", [ws, uid]);
    await sql("insert into public.profile_facts (workspace_id, kind, title) values ($1, 'skill', 'SQL')", [ws]);
    const [{ id: resume }] = await sql("insert into public.resumes (workspace_id, name, kind) values ($1, 'Main', 'role') returning id", [ws]);
    for (const text of ["SQL", "SQL and Python"]) await sql("insert into public.resume_versions (workspace_id, resume_id, number, change_note, content) values ($1, $2, 0, 'Changed', $3)", [ws, resume, text]);
    const versions = await sql("select id from public.resume_versions order by number");

    const paths = ["/app", "/app/today", "/app/jobs", "/app/jobs/new", `/app/jobs/${job}`, `/app/jobs/${applied}`, "/app/resumes", `/app/resumes/${resume}`, `/app/resumes/${resume}?from=${versions[0].id}&to=${versions[1].id}`, "/app/profile-facts", "/app/settings"];
    const refused = await refuseEveryRead({ api, base, page: ann, paths });
    await shot(ann, "failures-6-search");
    step(`job search: ${refused} reads on ${paths.length} pages, each one that fails is shown`);

    const alert = (text) => ann.getByRole("alert").filter({ hasText: text }).waitFor();
    const REFERENCE = /Please try again\. Reference: [0-9a-f]{8}/;
    const count = async (table) => Number((await sql(`select count(*) from public.${table}`))[0].count);
    // A refused change on the Today page, the skills page and a resume.
    for (const [path, button, method] of [
      ["/app/today", "Call Rita: Done", "PATCH"],
      ["/app/today", /Done, again in 7 days$/, "PATCH"],
      ["/app/today", /BI Developer.*: skipped$/, "POST /rest/v1/job_scores"],
      ["/app/profile-facts", "Confirm SQL", "PATCH"],
      ["/app/profile-facts", "Remove SQL", "DELETE"],
      [`/app/resumes/${resume}`, "Archive", "PATCH"],
    ]) {
      api.refuse(null);
      await ann.goto(base + path);
      const target = ann.getByRole("button", { name: button }).first();
      await target.waitFor();
      api.refuse((call) => call.startsWith(method));
      await target.click();
      await alert(REFERENCE);
      if (method === "DELETE") await shot(ann, "failures-7-skill");
      if (path === "/app/today" && method === "PATCH") await shot(ann, "failures-8-today");
    }
    assert.equal(await count("profile_facts"), 1);
    assert.equal(await count("job_scores"), 0);
    const [kept] = await sql("select t.completed_at, s.follow_up_on < current_date as due, j.stage, r.archived_at, f.confirmed_at from public.tasks t, public.submissions s, public.jobs j, public.resumes r, public.profile_facts f where j.id = $1", [job]);
    assert.deepEqual(kept, { completed_at: null, due: true, stage: "discovered", archived_at: null, confirmed_at: null });
    step("a refused button on Today, skills and resumes says so, and nothing changed");

    api.refuse(null);
    await ann.goto(`${base}/app/jobs/${job}`);
    const stage = ann.getByLabel("Stage", { exact: true });
    api.refuse((call) => call.startsWith("PATCH"));
    await stage.selectOption("qualified");
    await alert(REFERENCE);
    assert.equal(await stage.inputValue(), "discovered", "the list shows the saved stage again");
    step("a refused stage shows the saved one again");

    // The company cannot be saved: the typed job stays in the form, and no job is added.
    api.refuse(null);
    await ann.goto(`${base}/app/jobs/new?by=hand`);
    await ann.getByLabel("Job title").fill("ML Engineer");
    await ann.getByLabel("Company", { exact: false }).first().fill("Invented Labs");
    for (const method of ["GET", "POST"]) {
      api.refuse((call) => call.startsWith(`${method} /rest/v1/companies`));
      await ann.getByRole("button", { name: "Save job" }).click();
      await ann.getByRole("button", { name: "Saving…" }).waitFor({ state: "detached" });
      await alert(REFERENCE);
      assert.equal(await ann.getByLabel("Job title").inputValue(), "ML Engineer");
    }
    assert.equal(await count("jobs"), 2);
    step("a job whose company cannot be read or saved is not added, and the typed text stays");

    api.refuse((call) => call.startsWith("GET /rest/v1/contacts"));
    const file = await ann.request.get(`${base}/app/contacts/export`);
    assert.equal(file.status(), 500);
    assert.match(await file.text(), /could not be exported.*Reference: [0-9a-f]{8}/);
    api.refuse(null);
    await ann.goto(`${base}/app/profile-facts`);
    await ann.getByRole("button", { name: "Remove SQL" }).click();
    await ann.getByText("Skills (0)").waitFor();
    assert.equal(await count("profile_facts"), 0);
    step("a failed export says so, and with the database back a skill can be removed");
  },
  { companies: false, jobSearch: true },
);
