// The page of one submission: what it shows, its short forms, interviews, right to represent, timeline, and what happens when a part fails.
// With the job search off, as at launch, and on. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { moveTo, runInBrowser } from "./harness.mjs";

const ZONE = "America/Chicago";
const dayIn = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date(Date.now() + n * 86_400_000));

for (const jobSearch of [false, true]) await runInBrowser(
  `Submission page test, job search ${jobSearch ? "on" : "off"}`,
  async ({ api, base, person, shot, signUp, step }) => {
    const suffix = jobSearch ? "-js" : "";
    const sql = async (text, values) => (await api.pool.query(text, values)).rows;
    const start = async (name) => {
      const page = await person({ timezoneId: ZONE });
      await page.goto(`${base}/signup`);
      await signUp(page, name);
      await page.getByRole("heading", { name: /^Welcome/ }).waitFor();
      const [me] = await sql("select w.id as workspace_id, u.id as user_id from public.workspaces w join auth.users u on u.id = w.created_by where w.type = 'personal' and u.email = $1", [`${name.toLowerCase()}@test.invalid`]);
      const insert = async (table, values) => {
        const all = { ...me, ...values };
        const names = Object.keys(all);
        // As the person, so that the history names them.
        const client = await api.pool.connect();
        try {
          await client.query("select set_config('request.jwt.claims', $1, false), set_config('request.jwt.claim.sub', $2, false)", [JSON.stringify({ sub: me.user_id }), me.user_id]);
          return (await client.query(`insert into public.${table} (${names}) values (${names.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(all))).rows[0].id;
        } finally {
          await client.query("reset all");
          client.release();
        }
      };
      return { page, me, insert };
    };
    const { page: ann, me, insert } = await start("Ann");
    const address = (id) => `${base}/app/submissions/${id}`;
    const open = async (page, id, query = "") => {
      await page.goto(address(id) + query);
      await page.locator("main h1").first().waitFor();
    };
    const row = async (id) => (await sql("select to_jsonb(s) as r from public.submissions s where id = $1", [id]))[0]?.r;
    const card = (title, page = ann) => page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true, level: 2 }) });
    const form = (button, page = ann) => page.locator("form").filter({ has: page.getByRole("button", { name: button, exact: true }) });
    const fact = (name) => ann.locator("dl > div").filter({ has: ann.locator("dt").getByText(name, { exact: true }) }).locator("dd");
    const lines = () => card("Timeline").getByRole("listitem").evaluateAll((items) => items.map((i) => i.querySelector("p").innerText.replace(/\s+/g, " ")));
    const until = async (check, what) => {
      for (let i = 0; !(await check()); i++) {
        assert(i < 50, `${what} within 5 seconds`);
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    const fits = (page = ann) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    const openEdit = () => ann.getByText("Edit submission").click();

    const vendor = await insert("companies", { name: "Vendor A", kind: "vendor", relationship: "avoid" });
    const other = await insert("companies", { name: "Vendor B", kind: "vendor" });
    const client = await insert("companies", { name: "ABC Client", kind: "client" });
    const rita = await insert("contacts", { full_name: "Rita", company_id: vendor, email: "rita@vendor.invalid", phone: "+1 (555) 010-2030" });
    const job = await insert("jobs", { title: "Data Engineer", end_client_id: client, location: "Dallas, TX", work_mode: "hybrid", employment_type: "contract" });
    const main = await insert("submissions", { job_id: job, vendor_id: vendor, recruiter_id: rita, rate: 65, status: "submitted", submitted_at: "2026-01-03T03:00:00Z", rtr: "signed", rtr_expires_on: dayIn(5), notes: "First notes", next_step: "Call Rita" });

    // ---- reached from the job, title, way back ----
    await ann.goto(`${base}/app/jobs/${job}`);
    assert.equal(await ann.getByText("Edit submission").count(), 0, "editing moved to the submission's page");
    await ann.getByRole("link", { name: "Open submission through Vendor A" }).click();
    await ann.waitForURL((url) => url.pathname === `/app/submissions/${main}`);
    await ann.getByRole("heading", { name: "Data Engineer", level: 1 }).waitFor();
    await until(async () => (await ann.title()) === "Data Engineer via Vendor A · COSIT", "the title of the tab");
    await ann.getByText("ABC Client · via Vendor A").waitFor();
    for (const [name, text] of [["Job", /^Data Engineer\s+Dallas, TX · Hybrid · Contract$/], ["Vendor", /^Vendor A\s+Do not use$/], ["Rate", /^\$65\.00\/hr$/], ["Right to represent", /^Signed\s+Expires .* \(in 5 days\)$/], ["Submitted on", /^Jan 2(, 2026)?$/], ["Vendor contacted", /^Not recorded$/]])
      assert.match(await fact(name).innerText(), text, name);
    assert.equal(await fact("Resume used").count(), jobSearch ? 1 : 0);
    assert.equal(await fact("Recruiter").getByRole("link", { name: "rita@vendor.invalid" }).getAttribute("href"), "mailto:rita@vendor.invalid");
    assert.equal(await fact("Recruiter").getByRole("link", { name: "+1 (555)" }).getAttribute("href"), "tel:+15550102030");
    await ann.getByRole("region", { name: "Needs attention" }).getByText("RTR expires in 5 days.").waitFor();
    await ann.getByText(/^Added .* by you\. Last changed .*\.$/).waitFor();
    await shot(ann, `submission-page-1${suffix}`);
    await ann.getByRole("link", { name: "← Data Engineer" }).click();
    await ann.waitForURL(`${base}/app/jobs/${job}`);
    await open(ann, main, `?from=${encodeURIComponent("/app/pipeline")}`);
    await ann.getByRole("link", { name: "← Pipeline" }).click();
    await ann.waitForURL(`${base}/app/pipeline`);
    await open(ann, main, `?from=${encodeURIComponent("https://evil.invalid/app")}`);
    assert.equal(await ann.getByRole("link", { name: /^←/ }).getAttribute("href"), `/app/jobs/${job}`);
    step("it shows the facts and alerts, names the tab, and leads back to where the person came from, never outside COSIT");

    // ---- short forms, double click ----
    const next = form("Save next step");
    const notes = form("Save notes");
    await notes.getByLabel("Your notes").fill("Typed but not saved yet");
    await next.getByLabel("Next step").fill("Write to Rita");
    await next.getByLabel("Follow up on").fill(dayIn(-1));
    await next.getByRole("button", { name: "Save next step" }).dblclick();
    await next.getByText("Saved.", { exact: true }).waitFor();
    assert.deepEqual([(await row(main)).next_step, (await row(main)).follow_up_on, (await row(main)).notes], ["Write to Rita", dayIn(-1), "First notes"]);
    assert.equal(await notes.getByLabel("Your notes").inputValue(), "Typed but not saved yet", "saving one form keeps what is typed in another");
    await ann.getByRole("region", { name: "Needs attention" }).getByText(/^Follow-up overdue since/).waitFor();
    api.refuse((call) => call.startsWith("PATCH /rest/v1/submissions"));
    await notes.getByRole("button", { name: "Save notes" }).click();
    await notes.getByRole("alert").filter({ hasText: /^Nothing was saved\..*Reference: [0-9a-f]{8}/ }).waitFor();
    assert.equal(await notes.getByLabel("Your notes").inputValue(), "Typed but not saved yet");
    api.refuse(null);
    await notes.getByRole("button", { name: "Save notes" }).click();
    await notes.getByText("Saved.", { exact: true }).waitFor();
    assert.equal((await row(main)).notes, "Typed but not saved yet");
    await ann.getByRole("button", { name: "Followed up" }).click();
    await ann.getByText(/^Follow-up recorded\. Next one on /).waitFor();
    assert.equal((await row(main)).follow_up_on, dayIn(7));
    step("next step, notes and follow-up save on their own, a double click saves once, and typed text survives a failed save");

    // Changed in another tab.
    await sql("update public.submissions set rate = 70 where id = $1", [main]);
    await notes.getByLabel("Your notes").fill("From the old tab");
    await notes.getByRole("button", { name: "Save notes" }).click();
    await notes.getByRole("alert").filter({ hasText: "Nothing was saved: this submission changed after you opened this form." }).waitFor();
    assert.equal(await notes.getByLabel("Your notes").inputValue(), "From the old tab");
    await fact("Rate").getByText("$70.00/hr").waitFor();
    await notes.getByRole("button", { name: "Save notes" }).click();
    await notes.getByText("Saved.", { exact: true }).waitFor();
    step("a form that is older than another change says so, shows the change and keeps the text");

    // ---- edit form: RTR, first contact, the job ----
    await openEdit();
    const edit = form("Save submission");
    const save = async () => {
      await edit.getByRole("button", { name: "Save submission" }).click();
      await edit.getByText("Saved.", { exact: true }).waitFor();
    };
    assert.equal(await edit.locator('[name="job_id"]').count(), 0, "the job is not offered");
    const expires = edit.getByLabel("RTR expires on");
    assert.equal(await expires.inputValue(), dayIn(5));
    await edit.getByLabel("Right to represent (RTR)").selectOption("pending");
    assert.equal(await expires.isVisible(), false);
    await edit.getByLabel("First contact on").fill("2026-01-02");
    await save();
    assert.deepEqual([(await row(main)).rtr, (await row(main)).rtr_expires_on, (await row(main)).job_id], ["pending", null, job]);
    assert.equal(await fact("Vendor contacted").innerText().then((t) => /^Jan 2(, 2026)?$/.test(t)), true);
    await ann.getByRole("region", { name: "Needs attention" }).getByText("Sent without signed RTR.").waitFor();
    await edit.getByLabel("Right to represent (RTR)").selectOption("signed");
    assert.equal(await expires.isVisible(), true);
    assert.equal(await expires.inputValue(), "");
    await expires.fill(dayIn(-2));
    await save();
    await ann.getByRole("region", { name: "Needs attention" }).getByText(/^RTR expired /).waitFor();
    assert.match(await fact("Right to represent").innerText(), /^Signed\s+Expired /);
    await ann.getByRole("region", { name: "Needs attention" }).getByRole("link", { name: "Change the RTR" }).click();
    assert.equal(await ann.evaluate(() => document.activeElement.getAttribute("name")), "rtr", "the link opens the form at the field");
    step("an RTR has an expiry date with a warning, which goes when it is no longer signed, and the job cannot be changed");

    // ---- interviews ----
    const before = await insert("submissions", { job_id: job, vendor_id: other, status: "prospect" });
    await open(ann, before);
    await card("Interviews").getByText("Interviews need a submission that was sent. Set its status to Submitted first.").waitFor();
    assert.equal(await ann.getByText("Add an interview").count(), 0);
    await open(ann, main);
    const interviews = card("Interviews");
    await interviews.getByText("No interviews yet.").waitFor();
    await interviews.getByText("Add an interview").click();
    const add = form("Add interview");
    await add.getByText("In your time zone, America/Chicago.").waitFor();
    await add.getByRole("button", { name: "Add interview" }).click();
    await add.getByText("Date and time is required").waitFor();
    assert.equal(await ann.evaluate(() => document.activeElement.getAttribute("name")), "starts_at");
    await add.getByLabel("Date and time").fill("2027-03-14T02:30");
    await add.getByLabel("With").fill("Dana");
    await add.getByLabel("Interview notes").fill("Bring examples");
    await add.getByRole("button", { name: "Add interview" }).click();
    await add.getByText("This time does not exist: the clocks go forward then. Choose another time.").waitFor();
    assert.equal(await add.getByLabel("Interview notes").inputValue(), "Bring examples");
    await add.getByLabel("Date and time").fill("2027-07-05T14:30");
    api.refuse((call) => call.startsWith("POST /rest/v1/interviews"));
    await add.getByRole("button", { name: "Add interview" }).click();
    await add.getByRole("alert").filter({ hasText: /^Nothing was saved\./ }).waitFor();
    assert.equal(await add.getByLabel("Date and time").inputValue(), "2027-07-05T14:30");
    api.refuse(null);
    await add.getByRole("button", { name: "Add interview" }).dblclick();
    await add.getByText(/^Interview added for Jul 5(?:, 2027)?, 2:30\sPM CDT\. The status is now Interview\.$/).waitFor();
    const stored = () => sql("select id, starts_at, status, interviewer, user_id from public.interviews where submission_id = $1 order by starts_at", [main]);
    assert.deepEqual((await stored()).map((i) => [i.starts_at.toISOString(), i.status, i.interviewer, i.user_id]), [["2027-07-05T19:30:00.000Z", "scheduled", "Dana", me.user_id]]);
    assert.equal((await row(main)).status, "interviewing");
    await ann.locator("main").getByText("Interview", { exact: true }).first().waitFor();
    await shot(ann, `submission-page-2-interview${suffix}`);
    step("an interview needs a sent submission and a time that exists, is saved once, and the page says that the status moved");

    // The hour that comes twice: the first one when typed, and the second one stays when it is saved without a change.
    await add.getByLabel("Date and time").fill("2027-11-07T01:30");
    await add.getByRole("button", { name: "Add interview" }).click();
    await add.getByText(/^Interview added for Nov 7(?:, 2027)?, 1:30\sAM CDT\.$/).waitFor();
    const [{ id: twice }] = await sql("update public.interviews set starts_at = '2027-11-07T07:30:00Z' where submission_id = $1 and starts_at = '2027-11-07T06:30:00Z' returning id", [main]);
    await open(ann, main);
    const item = (text) => interviews.getByRole("listitem").filter({ hasText: text });
    const result = async (text, values) => {
      const box = item(text);
      if (!(await box.getByLabel("Result").isVisible())) await box.getByText("Move or record the result").click();
      for (const [label, value] of Object.entries(values)) await (label === "Result" ? box.getByLabel(label).selectOption(value) : box.getByLabel(label).fill(value));
      await box.getByRole("button", { name: "Save interview" }).click();
      await interviews.getByText("Saved. The status of the submission did not change.").first().waitFor();
    };
    await result("Nov 7", { Result: "cancelled" });
    assert.deepEqual((await sql("select starts_at, status from public.interviews where id = $1", [twice]))[0], { starts_at: new Date("2027-11-07T07:30:00Z"), status: "cancelled" });
    await item("Nov 7").getByText(/1:30\sAM CST/).first().waitFor();
    await item("Nov 7").getByText("Cancelled", { exact: true }).first().waitFor();
    await open(ann, main);
    await result("Jul 5", { "Date and time": "2027-07-06T09:00" });
    await item("Jul 6").waitFor();
    assert.equal((await stored())[0].starts_at.toISOString(), "2027-07-06T14:00:00.000Z");
    await open(ann, main);
    await result("Jul 6", { Result: "completed" });
    await item("Jul 6").getByText("Completed", { exact: true }).first().waitFor();
    await open(ann, main);
    await result("Jul 6", { Result: "no_show" });
    await item("Jul 6").getByText("Missed", { exact: true }).first().waitFor();
    assert.equal((await row(main)).status, "interviewing", "no result moves the status back");
    // From an old form.
    await open(ann, main);
    await item("Jul 6").getByText("Move or record the result").click();
    await item("Jul 6").getByLabel("Interview notes").fill("Went well");
    await sql("update public.interviews set status = 'completed' where id = $1", [(await stored())[0].id]);
    await item("Jul 6").getByRole("button", { name: "Save interview" }).click();
    await item("Jul 6").getByRole("alert").filter({ hasText: "Nothing was saved: this interview changed after you opened this form." }).waitFor();
    assert.deepEqual([await item("Jul 6").getByLabel("Interview notes").inputValue(), await item("Jul 6").getByLabel("Result").inputValue()], ["Went well", "completed"]);
    // Withdrawn in another tab, with the add form still open.
    await interviews.getByText("Add an interview").click();
    await add.getByLabel("Date and time").fill("2027-08-05T10:00");
    await sql("update public.submissions set status = 'withdrawn' where id = $1", [main]);
    await add.getByRole("button", { name: "Add interview" }).click();
    await interviews.getByText("This submission is closed (Withdrawn), so it cannot get a new interview. Change its status first.").waitFor();
    assert.equal((await stored()).length, 2);
    await sql("update public.submissions set status = 'interviewing' where id = $1", [main]);
    step("an interview can be moved, completed, cancelled and missed, also in the hour that comes twice, and no status goes back by itself");

    // ---- timeline ----
    await open(ann, main);
    const log = form("Log it");
    assert.equal(await log.getByLabel("What happened").isVisible(), false, "folded, so that the history is visible at once");
    await card("Timeline").getByText("Log a call, email or note").focus();
    await ann.keyboard.press("Enter");
    assert.equal(await log.getByLabel("What happened").isVisible(), true);
    await log.getByRole("button", { name: "Log it" }).click();
    await log.locator("[data-field-error]").first().waitFor();
    api.refuse((call) => call.startsWith("POST /rest/v1/activities"));
    await log.getByLabel("What happened").fill("Not saved yet");
    await log.getByRole("button", { name: "Log it" }).click();
    await log.getByRole("alert").waitFor();
    assert.equal(await log.getByLabel("What happened").inputValue(), "Not saved yet", "open, with what was typed");
    api.refuse(null);
    await log.getByLabel("Type").selectOption("call");
    await log.getByLabel("What happened").fill("Talked about the rate");
    await log.getByRole("button", { name: "Log it" }).click();
    await log.getByRole("status").filter({ hasText: "Logged." }).waitFor();
    await card("Timeline").getByRole("listitem").filter({ hasText: "Talked about the rate" }).waitFor();
    const all = await lines();
    for (const line of [/^Call Talked about the rate$/, /^Interview missed: Jul 6(?:, 2027)?, 9:00 AM$/, /^Interview completed: Jul 6(?:, 2027)?, 9:00 AM$/, /^Interview moved from Jul 5(?:, 2027)?, 2:30 PM to Jul 6(?:, 2027)?, 9:00 AM$/, /^Interview cancelled: Nov 7(?:, 2027)?, 1:30 AM$/, /^Interview scheduled for Jul 5(?:, 2027)?, 2:30 PM$/,
      /^Status changed from Submitted to Interview$/, /^RTR requested$|^RTR changed from Signed to Pending$/, /^RTR expiry removed: /, /^Vendor contacted$/, /^Rate changed from \$65\.00\/hr to \$70\.00\/hr$/, /^Notes updated$/, /^Follow-up date set to /, /^Submission added as Submitted$/])
      assert(all.some((l) => line.test(l)), `the timeline says ${line}, not only:\n${all.join("\n")}`);
    assert.match(await card("Timeline").getByRole("listitem").filter({ hasText: "Interview missed" }).innerText(), /[AP]M · you$/);
    assert.equal(await card("Timeline").getByRole("listitem").filter({ hasText: "Interview missed" }).getByRole("button").count(), 0);
    await open(ann, before);
    assert.deepEqual(await lines(), ["Submission added as New opportunity"], "the other submission of this job has its own");
    await open(ann, main);
    await ann.getByRole("button", { name: /^Delete this call/ }).click();
    await card("Timeline").locator("form").filter({ hasText: "Delete this entry?" }).getByRole("button", { name: "Delete" }).click();
    await card("Timeline").getByText("Talked about the rate").waitFor({ state: "detached" });
    const old = await insert("submissions", { job_id: await insert("jobs", { title: "Older" }), vendor_id: vendor, status: "prospect" });
    await sql("delete from public.job_events where submission_id = $1", [old]);
    await open(ann, old);
    await ann.getByText("This submission is older than its history. Earlier changes were not recorded.").waitFor();
    step("each submission has its own timeline, with every change, its time and person, and logged calls that can be deleted");

    // ---- tasks ----
    await open(ann, main);
    const tasks = form("Add");
    await tasks.getByLabel("New follow-up").fill("Send the form");
    await tasks.getByRole("button", { name: "Add", exact: true }).click();
    await ann.getByRole("button", { name: 'Mark "Send the form" done' }).waitFor();
    assert.deepEqual(await sql("select submission_id, job_id from public.tasks where title = 'Send the form'"), [{ submission_id: main, job_id: job }]);

    // ---- one part fails, the rest works ----
    for (const [call, text] of [
      ["GET /rest/v1/job_events", "We couldn't load the timeline. Nothing was lost."],
      ["GET /rest/v1/interviews", "We couldn't load the interviews. Nothing was lost."],
      ["GET /rest/v1/tasks", "We couldn't load the tasks. Nothing was lost."],
      ["GET /rest/v1/contacts", "We couldn't load the form. Nothing was lost."],
      ["GET /rest/v1/submissions?select=id", "We couldn't load the other submissions of this job. Nothing was lost."],
    ]) {
      api.refuse((c) => decodeURIComponent(c).startsWith(call));
      await open(ann, main);
      if (text.includes("the form")) await openEdit();
      const box = ann.getByRole("alert").filter({ hasText: text });
      await box.waitFor();
      assert.equal(await ann.getByRole("alert").filter({ hasText: "We couldn't load" }).count(), 1, `only one part fails: ${call}`);
      assert.match(await box.innerText(), /Reference for support: [0-9a-f]{8}/);
      assert.equal(await ann.getByText(/^(No interviews yet\.|No tasks\.)$/).count(), 0, "never the empty text");
      await fact("Rate").getByText("$70.00/hr").waitFor();
      await notes.getByLabel("Your notes").fill(`Saved while ${call} failed`);
      await notes.getByRole("button", { name: "Save notes" }).click();
      await notes.getByText("Saved.", { exact: true }).waitFor();
      api.refuse(null);
      await box.getByRole("button", { name: "Try again" }).click();
      await box.waitFor({ state: "detached" });
    }
    api.refuse((c) => decodeURIComponent(c).startsWith("GET /rest/v1/submissions?select=*"));
    await ann.goto(address(main));
    await ann.getByRole("heading", { name: "Something went wrong" }).waitFor();
    api.refuse(null);
    step("a part that cannot be read says so with a way to try again, and the rest of the page works");

    // ---- exceptions ----
    const second = await insert("submissions", { job_id: job, vendor_id: vendor, status: "prospect", duplicate_of: main, duplicate_reason: "Another team\nasked" });
    await open(ann, second);
    await ann.getByText("Exception: 2nd submission", { exact: true }).waitFor();
    await ann.getByText(/^Added on .* although a submission through Vendor A existed\. Reason: Another team\s+asked$/).waitFor();
    await card("Timeline").getByText("Added although a submission existed. Reason: Another team").waitFor();
    await shot(ann, `submission-page-3-exception${suffix}`);
    await ann.getByRole("link", { name: "Open the first submission" }).click();
    await ann.waitForURL(address(main));
    await ann.getByText("There is also an exception: 2nd submission through this vendor.").waitFor();
    await ann.getByRole("link", { name: "Open it" }).click();
    await ann.waitForURL(address(second));
    // Reopening or duplicating is still asked about.
    await sql("update public.submissions set status = 'withdrawn' where id = $1", [before]);
    await insert("submissions", { job_id: job, vendor_id: other, status: "prospect" });
    await open(ann, before);
    await moveTo(ann.locator("main"), "submitted");
    const question = ann.getByRole("group", { name: "Possible duplicate submission" });
    await question.waitFor();
    assert.match(await question.getByRole("link", { name: "Open existing submission" }).getAttribute("href"), /^\/app\/submissions\/[0-9a-f-]{36}$/);
    assert.equal((await row(before)).status, "withdrawn");
    step("an exception shows its reason and leads to the first submission and back, and the status menu still asks");

    // ---- deleted and archived ----
    const gone = await insert("companies", { name: "Short Lived", kind: "vendor" });
    const leaver = await insert("contacts", { full_name: "Leaver" });
    const lost = await insert("submissions", { job_id: await insert("jobs", { title: "Lost vendor" }), vendor_id: gone, recruiter_id: leaver, status: "prospect" });
    await sql("delete from public.companies where id = $1", [gone]);
    await sql("delete from public.contacts where id = $1", [leaver]);
    await open(ann, lost);
    await ann.getByText("Client not disclosed · Vendor was removed").waitFor();
    assert.equal(await fact("Vendor").innerText(), "Vendor was removed");
    await fact("Recruiter").getByText("Recruiter was removed.").waitFor();
    assert.equal(await ann.locator("main dl, main h1 + div").getByText("Direct application").count(), 0);
    const direct = await insert("submissions", { job_id: await insert("jobs", { title: "Direct one" }), status: "prospect" });
    await open(ann, direct);
    await ann.getByText("Client not disclosed · Direct application").waitFor();
    await fact("Recruiter").getByRole("link", { name: "Add one" }).click();
    assert.equal(await ann.evaluate(() => document.activeElement.getAttribute("name")), "recruiter_id");
    await sql("update public.companies set archived_at = now() where id = $1", [vendor]);
    await sql("update public.contacts set archived_at = now() where id = $1", [rita]);
    assert.equal(await (await open(ann, direct), edit).getByLabel("Vendor", { exact: true }).locator("option", { hasText: "Vendor A" }).count(), 0, "an archived vendor is not offered");
    await open(ann, main);
    assert.match(await fact("Vendor").innerText(), /Archived$/);
    await openEdit();
    assert.deepEqual([await edit.getByLabel("Vendor", { exact: true }).inputValue(), await edit.getByLabel("Recruiter").inputValue()], [vendor, rita], "a saved choice stays");
    await edit.getByLabel("Next step").fill("Still with them");
    await save();
    assert.deepEqual([(await row(main)).vendor_id, (await row(main)).recruiter_id], [vendor, rita]);
    step("a deleted vendor is no direct application, and archived ones stay where they were chosen");

    // ---- removing ----
    await open(ann, direct);
    await openEdit();
    await ann.getByRole("button", { name: "Remove submission" }).click();
    await form("Cancel").getByRole("button", { name: "Remove submission" }).click();
    await ann.waitForURL((url) => url.pathname.startsWith("/app/jobs/"));
    await ann.getByText("Submissions (0)").waitFor();
    await open(ann, main);
    await openEdit();
    await ann.getByText("This was sent, so it stays on record.").waitFor();
    assert.equal(await ann.getByRole("button", { name: "Remove submission" }).count(), 0);
    step("one that was never sent can be removed and leads to its job, and one that was sent cannot");

    // ---- keyboard ----
    await open(ann, main);
    await notes.getByLabel("Your notes").focus();
    await ann.keyboard.press("ControlOrMeta+A");
    await ann.keyboard.type("By keyboard");
    await ann.keyboard.press("Tab");
    await ann.keyboard.press("Enter");
    await notes.getByText("Saved.", { exact: true }).waitFor();
    await interviews.getByText("Add an interview").focus();
    await ann.keyboard.press("Enter");
    await add.getByLabel("Date and time").waitFor();
    step("notes and interviews work with the keyboard alone");

    // ---- phone, long words ----
    const long = "Supercalifragilistic".repeat(8);
    const wide = await insert("submissions", { job_id: await insert("jobs", { title: long.slice(0, 160) }), vendor_id: await insert("companies", { name: long.slice(0, 150), kind: "vendor" }), recruiter_id: await insert("contacts", { full_name: long.slice(0, 110), email: `${"long".repeat(15)}@vendor.invalid` }), status: "interviewing", submitted_at: "2026-01-02T10:00:00Z", next_step: long, notes: long, follow_up_on: dayIn(-3), portal: long });
    await insert("interviews", { submission_id: wide, starts_at: "2027-01-05T10:00:00Z", interviewer: long.slice(0, 150), notes: long });
    for (const width of [390, 320]) {
      await ann.setViewportSize({ width, height: 800 });
      await open(ann, main);
      for (const text of ["Data Engineer", "ABC Client · via Vendor A"]) assert((await ann.locator("main").getByText(text, { exact: true }).first().boundingBox()).y < 800, `${text} is visible without scrolling at ${width}`);
      for (const id of [main, wide]) {
        await open(ann, id);
        await openEdit();
        for (const summary of await ann.locator("main summary").all()) if (await summary.isVisible()) await summary.evaluate((s) => (s.parentElement.open = true));
        const wideOnes = await ann.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((e) => `${e.tagName}#${e.id}.${e.className}`.slice(0, 120)).slice(0, 12));
        assert(await fits(), `nothing scrolls sideways at ${width}, ${id === wide ? "long words" : "usual words"}: ${wideOnes.join("\n")}`);
      }
      await open(ann, main);
      await shot(ann, `submission-page-4-phone-${width}${suffix}`);
    }
    step("it fits a phone, also with long words and every form open");

    // ---- not found ----
    const { page: bob, me: bobMe, insert: bobInsert } = await start("Bob");
    const bobs = await bobInsert("submissions", { job_id: await bobInsert("jobs", { title: "Bob's job" }), status: "prospect" });
    const [{ id: org }] = await sql("insert into public.workspaces (type, name, created_by) values ('organization', 'Org', $1) returning id", [me.user_id]);
    await sql("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [org, me.user_id]);
    const inOrg = { workspace_id: org, user_id: me.user_id };
    const contact = await insert("contacts", { ...inOrg, full_name: "Candidate" });
    const candidate = await insert("candidates", { ...inOrg, contact_id: contact, arrangement: "w2" });
    const orgs = await insert("submissions", { ...inOrg, job_id: await insert("jobs", { ...inOrg, title: "Org job" }), candidate_id: candidate, status: "prospect" });
    const answers = [];
    for (const id of [bobs, orgs, "00000000-0000-4000-8000-000000000000", "not-an-id"]) {
      await ann.goto(address(id));
      await ann.getByRole("heading", { name: "Not found" }).waitFor();
      answers.push(`${await ann.title()} | ${await ann.locator("main").innerText()}`);
    }
    assert.equal(new Set(answers).size, 1, `the same answer for each: ${answers.join("\n")}`);
    // With Bob's id in Ann's forms.
    await ann.setViewportSize({ width: 1200, height: 900 });
    await open(ann, main);
    await interviews.getByText("Add an interview").click();
    await add.getByLabel("Date and time").fill("2027-08-05T10:00");
    await sql("update public.submissions set status = 'submitted', submitted_at = now() where id = $1", [bobs]);
    await add.locator('[name="submission_id"]').evaluate((e, id) => (e.value = id), bobs);
    await add.getByRole("button", { name: "Add interview" }).click();
    await add.getByRole("alert").filter({ hasText: "That no longer exists. Refresh the page." }).waitFor();
    await notes.getByLabel("Your notes").fill("Into another's record");
    await notes.locator('[name="id"]').evaluate((e, id) => (e.value = id), bobs);
    await notes.getByRole("button", { name: "Save notes" }).click();
    await notes.getByRole("alert").waitFor();
    assert.deepEqual([(await sql("select 1 from public.interviews where submission_id = $1", [bobs])).length, (await row(bobs)).notes, bobMe.workspace_id === me.workspace_id], [0, null, false]);
    await bob.goto(address(main));
    await bob.getByRole("heading", { name: "Not found" }).waitFor();
    const visitor = await person();
    await visitor.goto(address(main));
    await visitor.waitForURL(/\/login/);
    step("another person's, an organization's and a missing submission get the same answer, and their ids do nothing in a form");
  },
  { companies: false, jobSearch },
);
