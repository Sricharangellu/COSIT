// The everyday records: what is edited is really stored, history survives a deleted company, and the duplicate warning shows.
// As job seekers have it now, with the job search off. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { moveTo, runInBrowser } from "./harness.mjs";

await runInBrowser(
  "Records test",
  async ({ api, base, person, shot, signUp, step }) => {
    const part = async (name, run) => {
      await run();
      step(name);
    };
    const ann = await person();
    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();

    const sql = async (text, values) => (await api.pool.query(text, values)).rows;
    const [{ workspace, person: annId }] = await sql("select id as workspace, created_by as person from public.workspaces");
    const insert = async (table, values) => {
      const all = { ...values, user_id: annId, workspace_id: workspace };
      const names = Object.keys(all);
      return (await sql(`insert into public.${table} (${names}) values (${names.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(all)))[0].id;
    };
    const open = async (path) => {
      await ann.goto(base + path);
      await ann.locator("main h1").first().waitFor();
    };
    const formWith = (button) => ann.locator("form").filter({ has: ann.getByRole("button", { name: button, exact: true }) });
    const shows = (text) => ann.getByText(text).first().waitFor();
    const hides = async (text) => assert.equal(await ann.getByText(text).count(), 0, `${text} is not shown`);
    const stat = (label) => ann.locator("main li a").filter({ has: ann.getByText(label, { exact: true }) }).locator("span").filter({ hasText: /^[\d,]+$/ }).innerText();

    await part("the dashboard has its own text while there are no contacts, and counts instead of rates", async () => {
      const job = await insert("jobs", { title: "First job" });
      for (const status of ["rejected", "submitted", "offer", "interviewing"]) {
        const vendor = await insert("companies", { name: `Agency ${status}`, kind: "vendor" });
        await insert("submissions", { job_id: status === "rejected" ? job : await insert("jobs", { title: `Job ${status}` }), vendor_id: vendor, status, submitted_at: "2026-01-02T10:00:00Z" });
      }
      await open("/app");
      await shows("Add the recruiters you talk to");
      await hides(/spoken to every recruiter/);
      await hides(/→ (interview|offer)/);
      assert.deepEqual(await Promise.all(["Active submissions", "Submitted", "Interview", "Offer"].map(stat)), ["3", "1", "1", "1"]);
      await shot(ann, "records-1-dashboard");
    });

    await part("editing a company, a contact, a job and the profile stores every field", async () => {
      const oldCompany = await insert("companies", { name: "Old name", kind: "vendor" });
      const client = await insert("companies", { name: "Big Client", kind: "client" });
      const contact = await insert("contacts", { full_name: "Old contact" });
      const job = await insert("jobs", { title: "Old job" });
      const edits = [
        [`/app/companies/${oldCompany}`, "Edit company details", "Save changes", "Saved.", "companies", oldCompany, [
          ["Name", "name", "Acme Staffing"], ["Type", "kind", "employer"], ["Website", "website", "https://acme.invalid"],
          ["Location", "location", "Dallas, TX"], ["Notes", "notes", "Pays on time"],
        ]],
        [`/app/contacts/${contact}`, "Edit contact details", "Save changes", "Saved.", "contacts", contact, [
          ["Name", "full_name", "David Miller"], ["Company", "company_id", client], ["Title", "title", "Recruiter"], ["Email", "email", "david@acme.invalid"],
          ["Phone", "phone", "555 0100"], ["LinkedIn", "linkedin_url", "https://linkedin.invalid/david"], ["Notes", "notes", "Call after lunch"],
        ]],
        [`/app/jobs/${job}`, "Edit job details", "Save changes", "Saved.", "jobs", job, [
          ["Job title", "title", "BI Developer"], ["End client", "end_client_id", client], ["Location", "location", "Austin, TX"], ["Work mode", "work_mode", "hybrid"],
          ["Employment type", "employment_type", "full_time"], ["Duration", "duration", "12 months"], ["Status", "status", "on_hold"],
          ["Job posting link", "source_url", "https://jobs.invalid/1"], ["Description", "description", "Power BI and SQL"],
        ]],
        ["/app/settings", null, "Save profile", "Profile saved.", "profiles", annId, [
          ["Full name", "full_name", "Ann Example"], ["Headline", "headline", "Senior BI Developer"], ["Location", "location", "Plano, TX"],
          ["Work authorization", "work_authorization", "US Citizen"], ["Target rate (USD)", "target_rate", "72.50"], ["Per", "target_rate_unit", "annual"],
        ]],
      ];
      for (const [path, details, button, saved, table, id, fields] of edits) {
        const form = formWith(button);
        const field = (label) => form.getByLabel(label, { exact: true });
        const openForm = async () => {
          await open(path);
          if (details) await ann.getByText(details).click();
        };
        await openForm();
        for (const [label, , value] of fields) {
          const isList = (await field(label).evaluate((e) => e.tagName)) === "SELECT";
          await (isList ? field(label).selectOption(value) : field(label).fill(value));
        }
        await form.getByRole("button", { name: button }).click();
        await form.getByText(saved, { exact: true }).waitFor();
        const [row] = await sql(`select * from public.${table} where id = $1`, [id]);
        assert.deepEqual(fields.map(([, column]) => row[column]), fields.map(([, , value]) => value), `${table}: every field is stored`);
        await openForm();
        const shown = await Promise.all(fields.map(([label]) => field(label).inputValue()));
        assert.deepEqual(shown.map((v, i) => (fields[i][1] === "target_rate" ? Number(v) : v)), fields.map(([, column, value]) => (column === "target_rate" ? Number(value) : value)), `${table}: the form shows it again`);
      }
    });

    await part("an old form does not overwrite what was saved elsewhere, and nothing typed gets lost", async () => {
      const company = await insert("companies", { name: "Two Tabs", kind: "vendor", notes: "First", phone: "1" });
      const form = ann.locator("form").filter({ has: ann.locator('input[name="$seen"]') }); // its button has another name while it saves
      const field = (label) => form.getByLabel(label, { exact: true });
      const shown = () => Promise.all(["Notes", "Phone", "Location", "Type"].map((label) => field(label).inputValue()));
      const stored = async () => Object.values((await sql("select notes, phone, location, kind from public.companies where id = $1", [company]))[0]);
      const elsewhere = (change) => sql(`update public.companies set ${change} where id = $1`, [company]);
      const save = () => form.getByRole("button", { name: "Save changes" }).click();
      const saved = () => form.getByText("Saved.", { exact: true }).waitFor();
      const log = async (text) => {
        const logging = formWith("Log it");
        await logging.getByLabel("What happened").fill(text);
        await logging.getByRole("button", { name: "Log it" }).click();
        await ann.getByRole("listitem").filter({ hasText: text }).waitFor();
      };
      await open(`/app/companies/${company}`);
      await ann.getByText("Edit company details").click();

      await field("Notes").fill("Mine");
      await field("Location").fill("Plano, TX");
      await field("Type").selectOption("client");
      await elsewhere("notes = 'Newer', phone = '2', kind = 'employer'");
      await save();
      await form.getByText("Changed elsewhere after you opened this form: Type, Notes and Phone.").waitFor();
      assert.deepEqual(await stored(), ["Newer", "2", null, "employer"]);
      const newer = form.getByRole("region", { name: "Saved elsewhere" });
      assert.match(await newer.innerText(), /still in the form[^]*Notes\s+Newer$/);
      await shot(ann, "records-9-changed-elsewhere");
      assert.deepEqual(await shown(), ["Mine", "2", "Plano, TX", "employer"], "typed text stays, the rest shows the newer values");
      await field("Notes").fill("Newer, and mine");
      await newer.waitFor(); // still there while typing
      await save();
      await saved();
      assert.deepEqual(await stored(), ["Newer, and mine", "2", "Plano, TX", "employer"]);
      assert.equal(await newer.count(), 0);

      // Another action on the page brings newer values in, without a message. The next save must still not undo them.
      await field("Notes").fill("Unsaved text");
      await elsewhere("notes = 'Newest', phone = '3'");
      await log("Called about tabs");
      await ann.waitForFunction(() => [...document.querySelectorAll("input[name=phone]")].some((e) => e.value === "3"));
      assert.deepEqual(await shown(), ["Unsaved text", "3", "Plano, TX", "employer"]);
      await save();
      await form.getByText("Changed elsewhere after you opened this form: Notes.").waitFor();
      assert.deepEqual(await stored(), ["Newest", "3", "Plano, TX", "employer"]);
      await save();
      await saved();
      assert.deepEqual(await stored(), ["Unsaved text", "3", "Plano, TX", "employer"], "seen and decided");

      // A field that was saved here and then changed elsewhere follows, and saving something else does not bring the old text back.
      await elsewhere("notes = 'After that'");
      await log("Called again");
      await ann.waitForFunction(() => [...document.querySelectorAll("textarea[name=notes]")].some((e) => e.value === "After that"));
      await field("Location").fill("Austin, TX");
      await field("Location").press("Enter");
      await saved();
      assert.deepEqual(await stored(), ["After that", "3", "Austin, TX", "employer"]);
      assert(await field("Location").evaluate((e) => e === document.activeElement), "the keyboard stays where it was");

      // Typing goes on while a slow save runs.
      const slow = await api.pool.connect();
      try {
        await slow.query("begin");
        await slow.query("select 1 from public.companies where id = $1 for update", [company]);
        await field("Notes").fill("One");
        await save();
        await form.getByRole("button", { name: "Saving…" }).waitFor();
        await field("Notes").pressSequentially(" and two");
      } finally {
        await slow.query("commit");
        slow.release();
      }
      await form.getByRole("button", { name: "Save changes" }).waitFor();
      assert.deepEqual([(await stored())[0], (await shown())[0]], ["One", "One and two"]);
      await save();
      await saved();
      assert.equal((await stored())[0], "One and two");
    });

    await part("the client of a submission that was sent cannot be deleted, and the page says why", async () => {
      const client = await insert("companies", { name: "Kept Client", kind: "client" });
      const job = await insert("jobs", { title: "Kept client job", end_client_id: client });
      await open(`/app/companies/${client}`);
      await ann.getByText("Edit company details").click();
      const remove = ann.getByRole("button", { name: "Delete", exact: true });
      await remove.last().click();
      await insert("submissions", { job_id: job, status: "submitted", submitted_at: "2026-01-06T18:00:00Z" }); // sent in another tab
      await ann.locator("form").filter({ hasText: "Delete Kept Client?" }).getByRole("button", { name: "Delete", exact: true }).click();
      await shows(/^Nothing was deleted\. This company is the client of a submission that was sent/);
      await open(`/app/companies/${client}`);
      await ann.getByText("Edit company details").click();
      await shows("This is the client of a submission that was sent, so it cannot be deleted. Archive it instead.");
      assert.equal(await remove.count(), 0);
      assert.equal((await sql("select end_client_id from public.jobs where id = $1", [job]))[0].end_client_id, client);
    });

    await part("a rate of only $ is refused and the saved one stays", async () => {
      await open("/app/settings");
      const form = formWith("Save profile");
      await form.getByLabel("Target rate (USD)").fill("$");
      await form.getByRole("button", { name: "Save profile" }).click();
      await form.getByText("Enter a valid amount").waitFor();
      assert.equal((await sql("select target_rate from public.profiles"))[0].target_rate, "72.50");
    });

    const log = async (path, kind, summary, more = {}) => {
      await open(path);
      const form = formWith("Log it");
      await form.getByLabel("Type", { exact: true }).selectOption(kind);
      await form.getByLabel("What happened").fill(summary);
      const who = form.getByLabel("With (optional)");
      if (await who.count()) await who.selectOption(""); // a person may be chosen already
      if (more.when) await form.getByLabel("When", { exact: true }).fill(more.when);
      if (more.link) await form.getByLabel("Email or document link (optional)").fill(more.link);
      await form.getByRole("button", { name: "Log it" }).click();
      await form.getByText("Logged.", { exact: true }).waitFor();
      return (await sql("select * from public.activities where summary = $1", [summary]))[0];
    };

    await part("a logged call stores every field and updates the last contact", async () => {
      const company = await insert("companies", { name: "Call Agency", kind: "vendor" });
      const contact = await insert("contacts", { full_name: "Carl Caller", company_id: company });
      const call = await log(`/app/contacts/${contact}`, "call", "Talked about rates", { when: "2026-01-05T09:30", link: "https://mail.invalid/1" });
      const when = new Date("2026-01-05T09:30").toISOString();
      assert.deepEqual([call.kind, call.link_url, call.contact_id, call.company_id, call.occurred_at.toISOString()], ["call", "https://mail.invalid/1", contact, company, when]);
      assert.equal((await sql("select last_contacted_at from public.contacts where id = $1", [contact]))[0].last_contacted_at.toISOString(), when);
      await shows(/Last contact Jan 5\b/);
    });

    await part("deleting a company keeps everything logged on its contacts, and says what goes", async () => {
      const company = await insert("companies", { name: "Acme Inc", kind: "vendor" });
      const contact = await insert("contacts", { full_name: "Nora Noted", company_id: company });
      const job = await insert("jobs", { title: "Kept job", end_client_id: company });
      const task = await insert("tasks", { title: "Call Nora", company_id: company, contact_id: contact });
      const onContact = await log(`/app/contacts/${contact}`, "note", "Prefers email");
      assert.equal(onContact.company_id, company);
      const onCompany = await log(`/app/companies/${company}`, "note", "Office moved");
      const onJob = await insert("activities", { kind: "note", summary: "About the job", company_id: company, job_id: job });
      const kept = async () => (await sql("select id, company_id from public.activities where id = any($1)", [[onContact.id, onCompany.id, onJob]])).map((a) => [a.id, a.company_id]).sort();
      const press = async () => {
        await open(`/app/companies/${company}`);
        await ann.getByText("Edit company details").click();
        await ann.getByRole("button", { name: "Delete", exact: true }).last().click();
        const question = ann.locator("form").filter({ hasText: "Delete Acme Inc?" });
        assert.match(await question.innerText(), /logged only on this company.*deleted.*contacts, jobs and follow-ups stay, with everything logged on them/s);
        await shot(ann, "records-2-delete-company");
        await question.getByRole("button", { name: "Delete", exact: true }).click();
      };
      api.refuse((call) => call.startsWith("PATCH /rest/v1/activities"));
      await press();
      await ann.getByRole("alert").filter({ hasText: /Nothing was deleted\. .*Reference: [0-9a-f]{8}/ }).waitFor();
      assert.deepEqual(await kept(), [onContact.id, onCompany.id, onJob].map((id) => [id, company]).sort(), "nothing was unlinked or deleted");
      api.refuse(null);
      await press();
      await ann.waitForURL(`${base}/app/companies`);
      assert.equal((await sql("select 1 from public.companies where id = $1", [company])).length, 0);
      assert.deepEqual(await kept(), [onContact.id, onJob].map((id) => [id, null]).sort());
      assert.deepEqual(await sql("select company_id, contact_id from public.tasks where id = $1", [task]), [{ company_id: null, contact_id: contact }]);
      await open(`/app/contacts/${contact}`);
      await shows("Prefers email");
    });

    await part("deleting a contact or a job deletes only what belongs to nothing else, and says so", async () => {
      const company = await insert("companies", { name: "Staying Agency", kind: "vendor" });
      const stays = { contact_id: await insert("contacts", { full_name: "Staying Person" }), job_id: await insert("jobs", { title: "Staying job" }) };
      for (const [column, path, name, asks] of [
        ["contact_id", "/app/contacts", "Delete", /belong only to them are deleted\. .*also belong to a company or a job stay there\. .*follow-ups stay/],
        ["job_id", "/app/jobs", "Delete job", /belong only to this job are deleted\. .*also belong to a contact or a company stay there\. .*follow-ups stay/],
      ]) {
        const id = column === "contact_id" ? await insert("contacts", { full_name: "Gone Person", company_id: company }) : await insert("jobs", { title: "Gone job" });
        const other = column === "contact_id" ? "job_id" : "contact_id";
        const task = await insert("tasks", { title: `Task ${column}`, [column]: id });
        const alone = await insert("activities", { kind: "call", summary: `Alone ${column}`, [column]: id });
        const shared = await insert("activities", { kind: "call", summary: `Shared ${column}`, [column]: id, [other]: stays[other] });
        const atCompany = await insert("activities", { kind: "note", summary: `Company ${column}`, [column]: id, company_id: company });
        const entries = async () => (await sql(`select id, ${column} as gone, ${other} as other, company_id from public.activities where id = any($1)`, [[alone, shared, atCompany]])).sort((x, y) => x.id.localeCompare(y.id));
        const before = await entries();
        const press = async () => {
          await open(`${path}/${id}`);
          if (column === "contact_id") await ann.getByText("Edit contact details").click();
          await ann.getByRole("button", { name, exact: true }).last().click();
          const question = ann.locator("form").filter({ hasText: asks });
          await question.waitFor();
          await shot(ann, `records-7-delete-${column}`);
          await question.getByRole("button", { name, exact: true }).click();
        };
        api.refuse((call) => call.startsWith("PATCH /rest/v1/activities"));
        await press();
        await ann.getByRole("alert").filter({ hasText: /Nothing was deleted\. .*Reference: [0-9a-f]{8}/ }).waitFor();
        assert.deepEqual(await entries(), before, "nothing was detached or deleted");
        api.refuse(null);
        await press();
        await ann.waitForURL(base + path);
        const kept = [{ id: shared, gone: null, other: stays[other], company_id: null }, { id: atCompany, gone: null, other: null, company_id: company }];
        assert.deepEqual(await entries(), kept.sort((x, y) => x.id.localeCompare(y.id)));
        assert.deepEqual(await sql(`select ${column} as gone from public.tasks where id = $1`, [task]), [{ gone: null }]);
        await open(other === "job_id" ? `/app/jobs/${stays.job_id}` : `/app/contacts/${stays.contact_id}`);
        await shows(`Shared ${column}`);
        await open(`/app/companies/${company}`);
        await shows(`Company ${column}`);
      }
    });

    await part("removing a submission, or its job, keeps entries that also belong to a contact", async () => {
      const contact = await insert("contacts", { full_name: "Kept Person" });
      for (const what of ["submission", "job"]) {
        const job = await insert("jobs", { title: `Job of the ${what}` });
        const submission = await insert("submissions", { job_id: job, status: "prospect" });
        const shared = await insert("activities", { kind: "call", summary: `Shared with the ${what}`, submission_id: submission, contact_id: contact });
        const alone = await insert("activities", { kind: "note", summary: `Only the ${what}`, submission_id: submission });
        await open(what === "submission" ? `/app/submissions/${submission}` : `/app/jobs/${job}`);
        if (what === "submission") await ann.getByText("Edit submission").click();
        const name = what === "submission" ? "Remove submission" : "Delete job";
        await ann.getByRole("button", { name, exact: true }).click();
        await ann.locator("form").filter({ hasText: /^(Remove|Delete) this/ }).getByRole("button", { name, exact: true }).click();
        await (what === "submission" ? shows("Submissions (0)") : ann.waitForURL(`${base}/app/jobs`));
        assert.deepEqual(await sql("select id, contact_id, submission_id from public.activities where id = any($1)", [[shared, alone]]), [{ id: shared, contact_id: contact, submission_id: null }]);
      }
    });

    await part("a job shows the day it was added and its history, to its owner only", async () => {
      const job = await insert("jobs", { title: "Job with a past", created_at: "2026-01-05T18:00:00Z" });
      const vendor = await insert("companies", { name: "Past Vendor", kind: "vendor" });
      const sent = await insert("submissions", { job_id: job, vendor_id: vendor, status: "submitted", submitted_at: "2026-01-06T18:00:00Z" });
      const gone = await insert("submissions", { job_id: job, status: "prospect" });
      await sql("delete from public.submissions where id = $1", [gone]);
      await open(`/app/jobs/${job}`);
      await moveTo(ann.locator(`#submission-${sent}`), "interview");
      const history = ann.locator("section").filter({ has: ann.getByRole("heading", { name: "History", exact: true }) });
      const line = (text) => history.getByRole("listitem").filter({ hasText: text });
      await line("Status changed from Submitted to Interview").waitFor();
      assert.match(await line("Status changed").innerText(), /[AP]M · Past Vendor · you$/);
      await line("Job added").waitFor();
      await line("Submission deleted: Direct application, not sent").waitFor();
      await ann.getByText(/^· Added Jan 5\b/).waitFor();
      // Each line of a submission leads to it. Its details stay there, and more of them than one page holds push nothing out here.
      const added = line("Submission added as Submitted").getByRole("link", { name: "Past Vendor", exact: true });
      assert.equal(await added.getAttribute("href"), `/app/submissions/${sent}?from=${encodeURIComponent(`/app/jobs/${job}`)}`);
      await history.getByText("Each submission has its own full history on its page.").waitFor();
      await sql("update public.submissions set notes = 'x', rate = 65, rtr = 'signed', follow_up_on = current_date where id = $1", [sent]);
      await sql("insert into public.job_events (workspace_id, job_id, submission_id, kind) select $1, $2, $3, 'notes' from generate_series(1, 1100)", [workspace, job, sent]);
      const twice = await insert("submissions", { job_id: job, vendor_id: vendor, status: "prospect", duplicate_of: sent, duplicate_reason: "The client asked again" });
      const asked = await insert("submissions", { job_id: job, status: "prospect", rtr: "pending" });
      // A kind that this app does not know yet.
      await sql("alter table public.job_events drop constraint job_events_kind_check");
      await sql("insert into public.job_events (workspace_id, job_id, kind, new_value) values ($1, $2, 'later', 'x')", [workspace, job]);
      await open(`/app/jobs/${job}`);
      await line("Added although a submission existed. Reason: The client asked again").waitFor();
      await line("Submission added as RTR pending").locator(`a[href*="${asked}"]`).waitFor();
      await line("Job added").waitFor();
      // The RTR shows only as the stage in the line above, not as a change of its own.
      assert.equal(await line(/Notes|Rate|Follow-up/).count(), 0);
      assert.equal(await line(/RTR/).count(), 1);
      assert.equal(await history.getByRole("button", { name: /^Show older/ }).count(), 0);
      await sql("delete from public.submissions where id = $1", [twice]);
      await line("Something changed").waitFor();
      await shot(ann, "records-8-history");
      await ann.setViewportSize({ width: 320, height: 800 });
      assert.equal(await ann.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, "fits 320 px");
      await shot(ann, "records-8-history-phone");
      await ann.setViewportSize({ width: 1200, height: 900 });
      await sql("delete from public.job_events where job_id = $1", [job]);
      await open(`/app/jobs/${job}`);
      await shows("This job is older than its history. Earlier changes were not recorded.");
      const bob = await person();
      await bob.goto(`${base}/signup`);
      await signUp(bob, "Bob");
      await bob.getByRole("heading", { name: /^Welcome/ }).waitFor();
      await bob.goto(`${base}/app/jobs/${job}`);
      await bob.getByRole("heading", { name: "Not found" }).waitFor();
    });

    await part("a vendor or end client stays linked after its type changed", async () => {
      const turned = await insert("companies", { name: "Turned Client", kind: "client" }); // was a vendor
      const client = await insert("companies", { name: "Turned Vendor", kind: "vendor" }); // was an end client
      const job = await insert("jobs", { title: "Linked job", end_client_id: client });
      const submission = await insert("submissions", { job_id: job, vendor_id: turned, status: "submitted", submitted_at: "2026-01-02T10:00:00Z" });
      await open(`/app/submissions/${submission}`);
      await ann.getByText("Edit submission").click();
      const form = formWith("Save submission");
      await form.getByLabel("Next step").fill("Call on Monday");
      await form.getByRole("button", { name: "Save submission" }).click();
      await form.getByText("Saved.", { exact: true }).waitFor();
      assert.deepEqual(await sql("select vendor_id, next_step from public.submissions where id = $1", [submission]), [{ vendor_id: turned, next_step: "Call on Monday" }]);
      assert.equal(await form.getByLabel("Vendor", { exact: true }).locator("optgroup", { hasText: "Turned Client" }).getAttribute("label"), "End client");
      await open(`/app/jobs/${job}`);
      await ann.getByText("Add a vendor submission").click();
      assert.equal(await formWith("Add submission").getByLabel("Vendor", { exact: true }).locator("option", { hasText: "Turned Client" }).count(), 0, "not offered for a new submission");
      await ann.getByText("Edit job details").click();
      const details = formWith("Save changes");
      await details.getByLabel("Duration").fill("6 months");
      await details.getByRole("button", { name: "Save changes" }).click();
      await details.getByText("Saved.", { exact: true }).waitFor();
      assert.deepEqual(await sql("select end_client_id, duration from public.jobs where id = $1", [job]), [{ end_client_id: client, duration: "6 months" }]);
    });

    await part("the duplicate warning shows on the dashboard, the job list and the job, until one is withdrawn", async () => {
      const [a, b] = [await insert("companies", { name: "Vendor A", kind: "vendor" }), await insert("companies", { name: "Vendor B", kind: "vendor" })];
      const job = await insert("jobs", { title: "Twice sent", end_client_id: await insert("companies", { name: "Twice Client", kind: "client" }) });
      const add = async (vendor) => {
        const form = formWith("Add submission");
        if (!(await form.isVisible())) await ann.getByText("Add a vendor submission").click();
        await form.getByLabel("Vendor", { exact: true }).selectOption(vendor);
        await form.getByLabel("Status").selectOption("submitted");
        await form.getByRole("button", { name: "Add submission" }).click();
      };
      const row = () => ann.locator("main li").filter({ hasText: "Twice sent" });
      await open(`/app/jobs/${job}`);
      await add(a);
      await shows("Submissions (1)");
      await hides("Duplicate submission risk");
      await add(a);
      await ann.getByRole("group", { name: "Possible duplicate submission" }).waitFor();
      // Asked first. Nothing is saved until the person says so.
      const statuses = async () => (await sql("select v.name, s.status, s.submitted_at is not null as sent from public.submissions s join public.companies v on v.id = s.vendor_id where s.job_id = $1 order by v.name", [job])).map((r) => [r.name, r.status, r.sent]);
      const question = () => ann.getByRole("alert").or(ann.getByRole("group", { name: "Move to Interview?" })).filter({ hasText: "Already sent by Vendor A" });
      const anyway = () => ann.getByRole("button", { name: /^(Save|Move) anyway$/ }).click();
      await add(b);
      await question().waitFor();
      await shot(ann, "records-4-question");
      assert.deepEqual(await statuses(), [["Vendor A", "submitted", true]]);
      await anyway();
      await shows("Submissions (2)");
      assert.deepEqual(await statuses(), [["Vendor A", "submitted", true], ["Vendor B", "submitted", true]]);
      await ann.getByRole("alert").filter({ hasText: /Duplicate submission risk.*Twice Client by Vendor A and Vendor B/s }).waitFor();
      await open("/app/jobs");
      await row().getByText("Duplicate risk").waitFor();
      await open("/app");
      await ann.getByRole("alert").filter({ hasText: /Possible duplicate submissions.*Twice sent at Twice Client was sent by Vendor [AB] and Vendor [AB]/s }).waitFor();
      await shot(ann, "records-3-duplicate");
      await open(`/app/jobs/${job}`);
      await moveTo(ann.locator("main article, main li").filter({ has: ann.getByRole("combobox", { name: /^Move to/ }) }).first(), "withdrawn", { asks: true });
      await ann.getByText("Duplicate submission risk").waitFor({ state: "detached" });
      await open("/app/jobs");
      assert.equal(await row().getByText("Duplicate risk").count(), 0);
      await open("/app");
      await hides("Possible duplicate submissions");

      // The same question in the edit form, the status list of the job and the pipeline.
      await sql("update public.submissions set status = 'submitted' where job_id = $1 and vendor_id = $2", [job, a]);
      const [{ id: second }] = await sql("select id from public.submissions where job_id = $1 and vendor_id = $2", [job, b]);
      for (const [where, change] of [
        ["edit", async () => {
          await ann.getByText("Edit submission").click();
          const form = formWith("Save submission");
          await form.getByLabel("Status").selectOption("interviewing");
          await form.getByRole("button", { name: "Save submission" }).click();
        }],
        ["list", () => moveTo(ann.locator(`#submission-${second}`), "interview")],
        ["pipeline", () => moveTo(ann.locator(`#card-${second}`), "interview")],
      ]) {
        await sql("update public.submissions set status = 'prospect', submitted_at = null where id = $1", [second]);
        await open({ pipeline: "/app/pipeline", edit: `/app/submissions/${second}` }[where] ?? `/app/jobs/${job}`);
        await change();
        await question().waitFor();
        assert.deepEqual((await statuses())[1], ["Vendor B", "prospect", false], where);
        if (where === "pipeline") assert.equal(await ann.locator('section[data-column="new"]').locator(`#card-${second}`).count(), 1, "the card is where it was");
        await shot(ann, `records-5-question-${where}`);
        await anyway();
        await question().waitFor({ state: "detached" });
        for (let i = 0; i < 50 && (await statuses())[1][1] !== "interviewing"; i++) await ann.waitForTimeout(100);
        assert.deepEqual((await statuses())[1], ["Vendor B", "interviewing", true], where);
      }
      // Already a duplicate: another change does not ask again.
      await moveTo(ann.locator(`#card-${second}`), "offer");
      for (let i = 0; i < 50 && (await statuses())[1][1] !== "offer"; i++) await ann.waitForTimeout(100);
      assert.deepEqual((await statuses())[1], ["Vendor B", "offer", true]);
    });

    await part("the pages fit a phone and the tables fit a tablet, also with long names", async () => {
      const long = "Senior Power BI Developer and Analytics Engineer for Financial Reporting Platforms";
      const vendor = await insert("companies", { name: `Vendor ${long}`, kind: "vendor", location: "Dallas, TX" });
      const client = await insert("companies", { name: `Client ${long}`, kind: "client" });
      const contact = await insert("contacts", { full_name: "Maximilian Featherstonehaugh", company_id: vendor, title: "Senior Technical Recruiter", email: "maximilian.featherstonehaugh@staffing.invalid", phone: "+1 (555) 010-0100" });
      const job = await insert("jobs", { title: long, end_client_id: client });
      await insert("submissions", { job_id: job, vendor_id: vendor, recruiter_id: contact, status: "interviewing", submitted_at: "2026-01-02T10:00:00Z", next_step: long });
      const problems = [];
      for (const [width, paths] of [
        [360, ["/app", `/app/companies/${vendor}`, `/app/companies/${client}`, `/app/contacts/${contact}`]],
        [390, ["/app", `/app/companies/${vendor}`, `/app/companies/${client}`, `/app/contacts/${contact}`, `/app/jobs/${job}`, "/app/pipeline"]],
        [768, ["/app", `/app/companies/${vendor}`, `/app/contacts/${contact}`, "/app/contacts", "/app/companies"]],
      ]) {
        await ann.setViewportSize({ width, height: 900 });
        for (const path of paths) {
          await open(path);
          const [page, table] = await ann.evaluate(() => {
            const box = document.querySelector("main table")?.parentElement;
            // A table may scroll inside its box, but nothing may be cut off without a way to reach it.
            const cut = box && getComputedStyle(box).overflowX === "hidden" ? box.scrollWidth - box.clientWidth : 0;
            return [document.documentElement.scrollWidth - document.documentElement.clientWidth, cut];
          });
          if (page > 0 || table > 0) problems.push(`${path.replace(/[0-9a-f-]{36}/, "…")} at ${width}: page ${page} px, table ${table} px too wide`);
          if (width === 390 || path === "/app/contacts") await shot(ann, `records-6-${width}${path.replace(/[0-9a-f-]{36}/, "one").replaceAll("/", "-")}`);
        }
      }
      await ann.setViewportSize({ width: 1200, height: 900 });
      assert.deepEqual(problems, []);
    });

    await part("the dashboard and the pipeline read only what they show", async () => {
      const reads = async (path) => {
        api.calls.length = 0;
        await open(path);
        return api.calls.filter((c) => c.startsWith("GET /rest/v1/submission")).map(decodeURIComponent);
      };
      for (const read of [...(await reads("/app")), ...(await reads("/app/pipeline"))]) assert.doesNotMatch(read, /select=\*/);
      const rejected = await insert("jobs", { title: "Closed one" });
      await insert("submissions", { job_id: rejected, status: "rejected", submitted_at: "2026-01-02T10:00:00Z" });
      const board = await reads("/app/pipeline");
      const cards = board.filter((r) => r.startsWith("GET /rest/v1/submission_list"));
      assert(cards.length >= 10 && cards.every((r) => r.includes("limit=25")), "at most 25 for each column");
      assert(board.filter((r) => !cards.includes(r)).every((r) => r.includes("status=in.")), "and for the vendors of a job only what was sent");
      assert.equal(await ann.getByRole("link", { name: "Closed one", includeHidden: true }).isVisible(), false, "a closed one is in a folded column");
    });

    await part("with many duplicates the dashboard names 20 and says how many more there are", async () => {
      const [a, b] = [await insert("companies", { name: "Many A", kind: "vendor" }), await insert("companies", { name: "Many B", kind: "vendor" })];
      const before = (await sql("select job_id from public.submissions where status in ('submitted', 'screening', 'interviewing', 'offer', 'accepted') group by job_id having count(*) > 1")).length;
      for (let i = 0; i < 22; i++) {
        const job = await insert("jobs", { title: `Many ${i}` });
        for (const vendor_id of [a, b]) await insert("submissions", { job_id: job, vendor_id, status: "submitted", submitted_at: "2026-01-02T10:00:00Z" });
      }
      await open("/app");
      const box = ann.getByRole("alert").filter({ hasText: "Possible duplicate submissions" });
      assert.equal(await box.getByRole("listitem").count(), 21);
      await box.getByText(`And ${before + 2} more jobs.`).waitFor();
      // Sent submissions cannot be deleted, so first make them unsent.
      await sql("update public.submissions set status = 'prospect', submitted_at = null where job_id in (select id from public.jobs where title like 'Many %')");
      await sql("delete from public.jobs where title like 'Many %'");
    });

    await part("the dashboard counts more than 1,000 submissions", async () => {
      const active = Number((await stat("Active submissions")).replace(",", ""));
      await sql("with j as (insert into public.jobs (workspace_id, user_id, title) select $1, $2, 'Bulk ' || n from generate_series(1, 1100) n returning id) insert into public.submissions (workspace_id, user_id, job_id, status) select $1, $2, id, 'prospect' from j", [workspace, annId]);
      await open("/app");
      const now = Number((await stat("Active submissions")).replace(",", ""));
      await sql("delete from public.jobs where title like 'Bulk %'");
      await open("/app");
      assert.equal(now, 1100 + Number((await stat("Active submissions")).replace(",", "")), `was ${active} before`);
    });

    await part("the job list shows the status of the submission that got furthest", async () => {
      const job = await insert("jobs", { title: "Three routes" });
      for (const status of ["rejected", "interviewing", "submitted"]) {
        await insert("submissions", { job_id: job, vendor_id: await insert("companies", { name: `Route ${status}`, kind: "vendor" }), status, submitted_at: "2026-01-02T10:00:00Z" });
      }
      await open("/app/jobs");
      await ann.locator("main li").filter({ hasText: "Three routes" }).getByText("Interview", { exact: true }).waitFor();
    });

    await part("searching contacts finds _ , ( ) % \" and \\ as typed", async () => {
      await insert("contacts", { full_name: "Doe, John (IT)", email: "john_doe@x.invalid", title: 'The "100%" one \\ two' });
      await insert("contacts", { full_name: "Other Person", email: "johnXdoe@x.invalid", title: "The 100 one two" });
      for (const text of ["john_doe@x.invalid", "Doe, John", "(IT)", '"100%"', "\\ two"]) {
        await open(`/app/contacts?q=${encodeURIComponent(text)}`);
        assert.deepEqual(await ann.locator("main tbody a[href^='/app/contacts/']").allInnerTexts(), ["Doe, John (IT)"], text);
      }
    });
  },
  { companies: false },
);
