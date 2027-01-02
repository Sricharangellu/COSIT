// The same job through the same vendor again: the warning, cancel, an exception with a reason, a new attempt after a closed one, and two tabs
// at once. With the job search off, as at launch, and on. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { moveTo, runInBrowser } from "./harness.mjs";

for (const jobSearch of [false, true]) await runInBrowser(
  `Submissions test, job search ${jobSearch ? "on" : "off"}`,
  async ({ api, base, person, shot, signUp, step }) => {
    const ann = await person({ timezoneId: "America/Chicago" });
    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
    const sql = async (text, values) => (await api.pool.query(text, values)).rows;
    const [me] = await sql("select id as workspace_id, created_by as user_id from public.workspaces");
    const insert = async (table, values) => {
      const all = { ...me, ...values };
      const names = Object.keys(all);
      return (await sql(`insert into public.${table} (${names}) values (${names.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(all)))[0].id;
    };
    const a = await insert("companies", { name: "Vendor A", kind: "vendor" });
    const b = await insert("companies", { name: "Vendor B", kind: "vendor" });
    const rita = await insert("contacts", { full_name: "Rita", company_id: a });
    const omar = await insert("contacts", { full_name: "Omar", company_id: b });
    const newJob = (title) => insert("jobs", { title });
    const rowsOf = (job) => sql("select to_jsonb(s) as r from public.submissions s where job_id = $1 order by created_at, id", [job]).then((all) => all.map((x) => x.r));
    const open = async (page, job) => {
      await page.goto(`${base}/app/jobs/${job}`);
      await page.locator("main h1").first().waitFor();
      const details = page.locator("details").filter({ has: page.getByText("Add a vendor submission") });
      if ((await details.getAttribute("open")) === null) await page.getByText("Add a vendor submission").click();
    };
    const formOf = (page) => page.locator("form").filter({ has: page.getByRole("button", { name: "Add submission", exact: true }) });
    const warning = (page, name = "Possible duplicate submission") => page.getByRole("group", { name });
    const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute("name") ?? document.activeElement?.textContent);
    const until = async (check, what) => {
      for (let i = 0; !(await check()); i++) {
        assert(i < 50, `${what} within 5 seconds`);
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    const add = (page) => formOf(page).getByRole("button", { name: "Add submission", exact: true }).click();
    const typed = { rate: "70", next_step: "Call on Monday", notes: "Typed with care", follow_up_on: "2027-01-05" };
    const fill = async (page, more = {}) => {
      for (const [name, value] of Object.entries({ ...typed, ...more })) await formOf(page).locator(`[name="${name}"]`).fill(value);
    };
    const values = async (page) => Object.fromEntries(await Promise.all(Object.keys(typed).map(async (name) => [name, await formOf(page).locator(`[name="${name}"]`).inputValue()])));

    const job = await newJob("Data Engineer");
    const first = await insert("submissions", { job_id: job, vendor_id: a, recruiter_id: rita, status: "submitted", submitted_at: "2026-01-03T03:00:00Z", rate: 65, rtr: "signed" });
    const [original] = await rowsOf(job);
    const form = formOf(ann);
    await open(ann, job);
    assert.equal(await form.getByLabel("Vendor", { exact: true }).locator("option", { hasText: "Vendor A" }).innerText(), "Vendor A (already on this job)");
    assert.equal(await form.getByLabel("Vendor", { exact: true }).locator("option", { hasText: "Vendor B" }).innerText(), "Vendor B");
    await form.getByLabel("Recruiter").selectOption(omar);
    await form.getByLabel("Vendor", { exact: true }).selectOption(a);
    assert.equal(await form.getByLabel("Recruiter").inputValue(), omar, "another vendor does not change the chosen recruiter");
    assert.deepEqual(await form.getByLabel("Recruiter").locator("optgroup").evaluateAll((g) => g.map((x) => [x.label, x.innerText.trim()])), [["At Vendor A", "Rita"], ["Other contacts", "Omar"]]);
    await fill(ann);
    await add(ann);
    await warning(ann).waitFor();
    const text = await warning(ann).innerText();
    for (const part of ["This job already has a submission through this vendor.", "Review the existing submission before creating another one.", "Data Engineer", "It opens in a new tab, so what you typed here stays."]) assert(text.includes(part), part);
    assert.match(text, /Vendor A · Submitted · \$65\.00\/hr · Submitted Jan 2(, 2026)? · RTR signed · Recruiter Rita/, "the day is the one in the person's zone");
    assert.equal(await focused(ann), "Possible duplicate submission", "the focus is on the heading");
    assert.equal(await ann.getByText("Something went wrong").count(), 0);
    assert.equal((await rowsOf(job)).length, 1);
    await shot(ann, `submissions-1-warning${jobSearch ? "-js" : ""}`);
    step("the same vendor again: nothing is saved, and the warning shows the existing submission");

    const link = warning(ann).getByRole("link", { name: "Open existing submission" });
    const [tab] = await Promise.all([ann.context().waitForEvent("page"), link.click()]);
    await tab.waitForURL(`${base}/app/submissions/${first}`);
    await tab.getByText("Client not disclosed · via Vendor A").waitFor();
    await tab.close();
    await form.locator('[name="next_step"]').fill("Call on Tuesday");
    assert.equal(await warning(ann).count(), 1, "changing another field leaves the question open");
    await form.locator('[name="next_step"]').fill(typed.next_step);
    await warning(ann).getByRole("button", { name: "Cancel" }).click();
    await warning(ann).waitFor({ state: "detached" });
    assert.equal(await focused(ann), "vendor_id");
    assert.deepEqual([await values(ann), await form.getByLabel("Vendor", { exact: true }).inputValue(), await form.getByLabel("Recruiter").inputValue()], [typed, a, omar]);
    assert.equal((await rowsOf(job)).length, 1);
    step("open goes to the existing one in a new tab, and cancel keeps everything typed and goes to Vendor");

    // Enter in a field asks again, also while the reason is open: it never adds the exception.
    await add(ann);
    await warning(ann).waitFor();
    const more = warning(ann).getByRole("button", { name: "Add another one anyway" });
    assert.equal(await more.getAttribute("aria-expanded"), "false");
    assert.equal(await ann.getByLabel("Why do you need a second one?").isVisible(), false);
    await more.focus();
    await ann.keyboard.press("Enter");
    assert.equal(await more.getAttribute("aria-expanded"), "true");
    const reason = ann.getByLabel("Why do you need a second one?");
    await reason.fill("Another team");
    await form.locator('[name="next_step"]').press("Enter");
    await until(async () => (await focused(ann)) === "Possible duplicate submission", "asked again");
    assert.equal(await reason.inputValue(), "Another team", "the reason being typed stays");
    assert.equal((await rowsOf(job)).length, 1);
    const send = warning(ann).getByRole("button", { name: "Add with this reason" });
    for (const [bad, message] of [["", "Write a reason, or cancel."], ["   ", "Write a reason, or cancel."], ["ab", "Write at least 3 characters"]]) {
      await reason.fill(bad);
      await send.click();
      await warning(ann).getByText(message).waitFor();
      assert.equal(await focused(ann), "duplicate_reason");
      assert.equal(await reason.getAttribute("aria-invalid"), "true");
    }
    assert.equal((await rowsOf(job)).length, 1);
    assert.deepEqual(await values(ann), typed);
    await shot(ann, `submissions-2-reason${jobSearch ? "-js" : ""}`);
    step("an exception without a reason is refused at the field, and Enter never adds one");

    api.refuse((call) => call.startsWith("GET /rest/v1/submissions"));
    await reason.fill("A second team of the client asked");
    await send.click();
    await form.getByRole("alert").filter({ hasText: /We couldn't check for an existing submission\. Nothing was saved\. Try again\./ }).waitFor();
    api.refuse(null);
    assert.equal(await reason.inputValue(), "A second team of the client asked");
    // By keyboard, as a person would after typing the reason.
    await reason.focus();
    await ann.keyboard.press("Tab");
    await ann.keyboard.press("Enter");
    await form.getByText("Submission added.").waitFor();
    await warning(ann).waitFor({ state: "detached" });
    assert.equal(await focused(ann), "vendor_id", "the focus does not go back to the top of the page");
    let rows = await rowsOf(job);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], original, "the first submission is unchanged in every field");
    assert.deepEqual([rows[1].duplicate_of, rows[1].duplicate_reason, rows[1].notes, rows[1].recruiter_id, rows[1].follow_up_on], [first, "A second team of the client asked", typed.notes, omar, typed.follow_up_on]);
    const second = ann.locator(`#submission-${rows[1].id}`);
    await second.getByText("Exception: 2nd submission", { exact: true }).waitFor();
    await second.getByText(/^Added on .* although a submission through Vendor A existed\. Reason: A second team of the client asked$/).waitFor();
    assert.equal(await ann.locator(`#submission-${first}`).getByText(/2nd submission|Exception/).count(), 0);
    assert.deepEqual(await sql("select submission_id, new_value, actor_id from public.job_events where kind = 'override'"), [{ submission_id: rows[1].id, new_value: "A second team of the client asked", actor_id: me.user_id }]);
    await shot(ann, `submissions-3-exception${jobSearch ? "-js" : ""}`);
    step("with a reason it is saved and marked, the first one is unchanged, and the history names the reason and the person");

    // A third: about the newest one, with a link to each.
    await form.getByLabel("Vendor", { exact: true }).selectOption(a);
    await add(ann);
    await warning(ann).waitFor();
    assert.equal(await warning(ann).getByRole("link", { name: /^Open existing submission/ }).count(), 2);
    await form.getByLabel("Vendor", { exact: true }).selectOption(b);
    await warning(ann).waitFor({ state: "detached" });
    step("a third one is asked about too, and choosing another vendor closes the question");

    // Both questions in one. The other vendor's sentence appears when the new one counts as sent.
    const both = await newJob("Both questions");
    await insert("submissions", { job_id: both, vendor_id: a, status: "submitted", submitted_at: "2026-01-02T18:00:00Z" });
    await insert("submissions", { job_id: both, vendor_id: b, status: "submitted", submitted_at: "2026-01-02T18:00:00Z" });
    await open(ann, both);
    await form.getByLabel("Vendor", { exact: true }).selectOption(a);
    await add(ann);
    await warning(ann).waitFor();
    const also = warning(ann).getByText("Vendor B has also sent you to this job. Many clients reject candidates who arrive twice.");
    assert.equal(await also.count(), 0);
    await more.click();
    await reason.fill("Another team");
    await form.getByLabel("Status").selectOption("submitted");
    await send.click();
    await also.waitFor();
    assert.equal((await rowsOf(both)).length, 2);
    assert.equal(await reason.inputValue(), "Another team");
    await send.click();
    await until(async () => (await rowsOf(both)).length === 3, "saved with one more click");
    assert.equal(await ann.getByRole("button", { name: "Save anyway" }).count(), 0, "it does not ask a second time");
    step("the warning about the other vendor comes with the first question, and both are answered once");

    // Only the other vendor's question. Enter asks again, in the form for a new one and in that for a saved one.
    const other = await newJob("Other vendor");
    await insert("submissions", { job_id: other, vendor_id: b, status: "submitted", submitted_at: "2026-01-02T18:00:00Z" });
    const enterTwice = async (field) => {
      await field.press("Enter");
      const anyway = ann.getByRole("button", { name: "Save anyway" });
      await anyway.evaluate((button) => button.setAttribute("data-first-time", ""));
      await field.press("Enter");
      await ann.locator("button[data-first-time]").waitFor({ state: "detached" }); // sent again
      await anyway.waitFor();
      await ann.getByText(/Already sent by Vendor B/).waitFor();
    };
    await open(ann, other);
    await form.getByLabel("Vendor", { exact: true }).selectOption(a);
    await form.getByLabel("Status").selectOption("submitted");
    await form.getByLabel("Next step").fill("Typed");
    await enterTwice(form.getByLabel("Next step"));
    assert.equal((await rowsOf(other)).length, 1);
    const unsent = await insert("submissions", { job_id: other, vendor_id: a, status: "prospect" });
    await ann.goto(`${base}/app/submissions/${unsent}`);
    await ann.getByText("Edit submission").click();
    const unsentItem = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Save submission" }) });
    await unsentItem.getByLabel("Status", { exact: true }).selectOption("submitted");
    await enterTwice(unsentItem.getByLabel("Next step"));
    assert.equal((await rowsOf(other)).find((r) => r.id === unsent).status, "prospect");
    await ann.getByRole("button", { name: "Save anyway" }).click();
    await until(async () => (await rowsOf(other)).find((r) => r.id === unsent).status === "submitted", "saved by its own button");
    step("Enter never answers the question about another vendor, only its button does");

    // The mark and the names on the other pages.
    const page = async (path) => {
      await ann.goto(base + path);
      await ann.locator("main h1").first().waitFor();
    };
    await sql("update public.submissions set status = 'submitted', submitted_at = now(), recruiter_id = $2 where job_id = $1 and duplicate_reason is not null", [job, rita]);
    for (const path of ["/app/pipeline", `/app/companies/${a}`, `/app/contacts/${rita}`]) {
      await page(path);
      assert.equal(await ann.locator("main li").filter({ hasText: "Data Engineer" }).getByText(/^Exception(: 2nd submission)?$/).count(), 1, path);
    }
    await page("/app/jobs");
    const listed = (title) => ann.locator("main li").filter({ hasText: title });
    await listed("Data Engineer").getByText("1 vendor: Vendor A", { exact: true }).or(listed("Data Engineer").getByText(/· 1 vendor: Vendor A$/)).waitFor();
    assert.equal(await listed("Data Engineer").getByText("Duplicate risk").count(), 0);
    await listed("Both questions").getByText(/2 vendors: (Vendor A, Vendor B|Vendor B, Vendor A)$/).waitFor();
    await page("/app");
    await ann.getByRole("alert").getByRole("listitem").filter({ hasText: "Both questions" }).getByText(/was sent by Vendor [AB] and Vendor [AB]\.$/).waitFor();
    step("the other pages mark an exception, and name each vendor once");

    // After a closed one: a warning, no reason.
    const closed = await newJob("Closed before");
    const old = await insert("submissions", { job_id: closed, vendor_id: a, status: "submitted", submitted_at: "2026-01-02T18:00:00Z" });
    await sql("update public.submissions set status = 'withdrawn' where id = $1", [old]);
    const today = new Date().toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" });
    await open(ann, closed);
    await form.getByLabel("Vendor", { exact: true }).selectOption(a);
    await fill(ann);
    await add(ann);
    const before = warning(ann, "Submitted through this vendor before");
    await before.getByText(`This job had a submission through Vendor A. It was withdrawn on ${today}.`).waitFor();
    assert.equal(await before.getByLabel("Why do you need a second one?").count(), 0);
    assert.equal((await rowsOf(closed)).length, 1);
    await shot(ann, `submissions-4-closed${jobSearch ? "-js" : ""}`);
    await before.getByRole("button", { name: "Submit again" }).click();
    await until(async () => (await rowsOf(closed)).length === 2, "saved");
    rows = await rowsOf(closed);
    assert.deepEqual([rows[1].duplicate_of, rows[1].duplicate_reason, rows[1].notes], [null, null, typed.notes]);
    await ann.locator(`#submission-${rows[1].id}`).getByText("2nd submission", { exact: true }).waitFor();
    step("after a withdrawn one it warns, and Submit again needs no reason");

    // Reopening the old one, in the list and in its form, and giving another one the same vendor.
    const reopened = ann.locator(`#submission-${old}`);
    await moveTo(reopened, "submitted");
    const inOld = reopened.getByRole("group", { name: "Possible duplicate submission" });
    await inOld.waitFor();
    assert.equal(await inOld.getByRole("button", { name: "Add another one anyway" }).count(), 0, "no exception for a change");
    assert.equal((await rowsOf(closed)).find((r) => r.id === old).status, "withdrawn");
    await shot(ann, `submissions-5-reopen${jobSearch ? "-js" : ""}`);
    await inOld.getByRole("button", { name: "Cancel" }).click();
    await inOld.waitFor({ state: "detached" });
    const openOld = async () => {
      await ann.goto(`${base}/app/submissions/${old}`);
      await ann.getByText("Edit submission").click();
    };
    await openOld();
    const inForm = ann.locator("details").getByRole("group", { name: "Possible duplicate submission" });
    const edit = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Save submission" }) });
    await edit.getByLabel("Status", { exact: true }).selectOption("submitted");
    await edit.getByLabel("Notes").fill("Still here");
    await edit.getByRole("button", { name: "Save submission" }).click();
    await inForm.waitFor();
    assert.equal(await inForm.getByRole("button", { name: "Add another one anyway" }).count(), 0);
    await inForm.getByRole("button", { name: "Cancel" }).click();
    assert.deepEqual([await edit.getByLabel("Notes").inputValue(), await edit.getByLabel("Status", { exact: true }).inputValue()], ["Still here", "submitted"]);
    await edit.getByLabel("Vendor", { exact: true }).selectOption(b);
    await edit.getByRole("button", { name: "Save submission" }).click();
    await edit.getByText("Saved.", { exact: true }).waitFor();
    await edit.getByLabel("Vendor", { exact: true }).selectOption(a);
    await edit.getByRole("button", { name: "Save submission" }).click();
    await inForm.waitFor();
    rows = await rowsOf(closed);
    assert.deepEqual([rows[0].vendor_id, rows[0].status, rows[0].notes], [b, "submitted", "Still here"]);
    step("reopening, and changing the vendor of a saved one, shows the same warning without a way round it");

    // The job of a submission cannot be changed, also with a changed form.
    await openOld();
    await edit.evaluate((f, id) => {
      const field = document.createElement("input");
      Object.assign(field, { type: "hidden", name: "job_id", value: id });
      f.append(field);
    }, both);
    await edit.getByLabel("Next step").fill("Moved?");
    await edit.getByRole("button", { name: "Save submission" }).click();
    await until(async () => (await rowsOf(closed)).some((r) => r.next_step === "Moved?"), "saved");
    assert.equal((await rowsOf(both)).length, 3);
    step("a changed form cannot move a submission to another job");

    // An edit form that is older than a change of the right to represent.
    const any = old;
    await sql("update public.submissions set rtr = 'signed' where id = $1", [any]);
    await edit.getByLabel("Next step").fill("From the old form");
    await edit.getByRole("button", { name: "Save submission" }).click();
    await edit.getByRole("alert").filter({ hasText: "Nothing was saved: this submission changed after you opened this form. Check the form, then save again." }).waitFor();
    assert.equal(await edit.getByLabel("Right to represent (RTR)").inputValue(), "signed");
    assert.equal(await edit.getByLabel("Next step").inputValue(), "From the old form");
    await edit.getByRole("button", { name: "Save submission" }).click();
    await edit.getByText("Saved.", { exact: true }).waitFor();
    const now = (await rowsOf(closed)).find((r) => r.id === any);
    assert.deepEqual([now.rtr, now.next_step], ["signed", "From the old form"]);
    step("an old form does not undo a change made elsewhere, and saves after a second look");

    // Two tabs that pass the check before either has saved: both inserts are held back until both are there.
    for (const exception of [false, true]) {
      const raced = await newJob(`Two tabs ${exception}`);
      if (exception) await insert("submissions", { job_id: raced, vendor_id: a, status: "prospect" });
      const tabs = [ann, await ann.context().newPage()];
      for (const t of tabs) {
        await open(t, raced);
        await formOf(t).getByLabel("Vendor", { exact: true }).selectOption(a);
        await fill(t);
        if (!exception) continue;
        await add(t);
        await warning(t).getByRole("button", { name: "Add another one anyway" }).click();
        await t.getByLabel("Why do you need a second one?").fill("Another team");
      }
      // The lock lets both read, and makes both inserts wait until both checks are over.
      const lock = await api.pool.connect();
      await lock.query("begin");
      await lock.query("lock table public.submissions in share mode");
      for (const t of tabs) await (exception ? warning(t).getByRole("button", { name: "Add with this reason" }).click() : add(t));
      await until(async () => (await sql("select count(*)::int as n from pg_locks where not granted and relation = 'public.submissions'::regclass"))[0].n === 2, "both are saving");
      await lock.query("commit");
      lock.release();
      const told = async (t) => (await warning(t).count()) === 1 && (await focused(t)) === "Possible duplicate submission";
      await until(async () => (await told(tabs[0])) !== (await told(tabs[1])), "one is saved and the other is told");
      const loser = (await told(tabs[0])) ? tabs[0] : tabs[1];
      const winner = tabs.find((t) => t !== loser);
      await warning(winner).waitFor({ state: "detached" });
      assert.equal((await rowsOf(raced)).length, exception ? 2 : 1);
      assert.equal(await warning(loser).count(), 1);
      assert.equal(await loser.getByText(/Something went wrong|Reference:/).count(), 0);
      assert.deepEqual(await values(loser), typed);
      if (exception) assert.equal(await loser.getByLabel("Why do you need a second one?").inputValue(), "Another team");
      await tabs[1].close();
    }
    step("two tabs at once, plain or with a reason: one is saved, the other shows the warning and keeps what was typed");

    // Direct applications follow the same rule. On a phone.
    const direct = await newJob("Applied directly");
    await insert("submissions", { job_id: direct, status: "prospect" });
    for (const width of [360, 320]) {
      await ann.setViewportSize({ width, height: 800 });
      await open(ann, direct);
      await add(ann);
      await warning(ann).getByText("This job already has a direct application.").waitFor();
      await more.click();
      const boxes = await Promise.all([link, warning(ann).getByRole("button", { name: "Cancel" })].map((x) => x.boundingBox()));
      assert(boxes[1].y >= boxes[0].y + boxes[0].height && boxes[0].width === boxes[1].width, "the buttons are below each other and equally wide");
      assert(await ann.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `nothing scrolls sideways at ${width}`);
      await shot(ann, `submissions-6-phone-${width}${jobSearch ? "-js" : ""}`);
    }
    await ann.goto(`${base}/app/jobs/${job}`);
    await ann.getByText("Exception: 2nd submission").waitFor();
    assert(await ann.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "the marked submission fits a phone");
    step("a direct application is treated the same, and it all fits a phone");

    const bob = await person();
    await bob.goto(`${base}/signup`);
    await signUp(bob, "Bob");
    await bob.getByRole("heading", { name: /^Welcome/ }).waitFor();
    await bob.goto(`${base}/app/submissions/${first}`);
    await bob.getByRole("heading", { name: "Not found" }).waitFor();
    step("another person does not see the submission a warning links to");
  },
  { companies: false, jobSearch },
);
