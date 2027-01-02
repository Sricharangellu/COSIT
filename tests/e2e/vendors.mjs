// Vendors and recruiters: archive, similar ones, "Do not use", and a recruiter who changes vendor. With the job search off, as at launch.
// How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser(
  "Vendors test",
  async ({ api, base, person, shot, signUp, step }) => {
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
    const open = async (path, page = ann) => {
      await page.goto(base + path);
      await page.locator("main h1").first().waitFor();
    };
    const formWith = (button) => ann.locator("form").filter({ has: ann.getByRole("button", { name: button, exact: true }) });
    const names = () => ann.locator("main tbody tr td:first-child a").allInnerTexts();
    const button = (name) => ann.getByRole("button", { name, exact: true });
    const focused = (locator) => locator.evaluate((e) => e === document.activeElement);
    const until = async (check, what) => {
      for (let i = 0; i < 50; i++) {
        if (await check()) return;
        await ann.waitForTimeout(100);
      }
      assert.fail(`did not happen in 5 seconds: ${what}`);
    };
    const question = () => ann.getByRole("group", { name: /have this/ });
    const total = async (table) => (await sql(`select count(*)::int as n from public.${table}`))[0].n;

    // ---- a vendor with everything, and a similar one
    await open("/app/companies?kind=vendor");
    await ann.getByRole("heading", { name: "Vendors (0)" }).waitFor();
    const add = formWith("Save vendor");
    await add.getByLabel("Name", { exact: true }).fill("TechStaff");
    await add.getByLabel("Relationship").selectOption({ label: "Preferred" });
    await add.getByLabel("Website").fill("https://www.techstaff.invalid/jobs");
    await add.getByLabel("Location").fill("Dallas, TX");
    await add.getByLabel("Email").fill("desk@techstaff.invalid");
    await add.getByLabel("Phone").fill("555 0100");
    await add.getByLabel("Address").fill("1 Main Street");
    await add.getByRole("button", { name: "Save vendor" }).dblclick();
    await ann.waitForURL(/companies\/[0-9a-f-]{36}/);
    for (const text of ["Preferred", "desk@techstaff.invalid", "555 0100", "1 Main Street"]) await ann.locator("main").getByText(text, { exact: true }).first().waitFor();
    const [tech] = await sql("select id, relationship, address, email, phone from public.companies");
    assert.deepEqual({ ...tech, id: 0 }, { id: 0, relationship: "preferred", address: "1 Main Street", email: "desk@techstaff.invalid", phone: "555 0100" });
    assert.equal(await total("companies"), 1, "a double click adds one");
    await open("/app/companies?kind=client");
    await ann.getByText("Add a company").click();
    const other = formWith("Save company");
    assert.equal(await other.getByLabel("Relationship").isVisible(), false);
    await other.getByLabel("Type", { exact: true }).selectOption("vendor");
    assert.equal(await other.getByLabel("Relationship").isVisible(), true);
    step("a vendor keeps relationship, address, email and phone. The relationship is asked for vendors only");

    const openAdd = async () => {
      await open("/app/companies?kind=vendor");
      await ann.getByText("Add a vendor").click();
    };
    for (const [name, website, reason] of [["Tech Staff, Inc.", "", "same name"], ["Another Name", "http://techstaff.invalid", "same website"]]) {
      await openAdd();
      await add.getByLabel("Name", { exact: true }).fill(name);
      await add.getByLabel("Website").fill(website);
      await button("Save vendor").click();
      await question().getByRole("heading", { name: "You may already have this vendor" }).waitFor();
      assert.match(await question().innerText(), new RegExp(`TechStaff · Dallas, TX · ${reason} · 0 submissions`));
      assert.equal(await question().getByRole("link", { name: /^Open TechStaff/ }).getAttribute("target"), "_blank");
      assert(await focused(question().getByRole("heading")), "the question gets the focus");
      assert.equal(await total("companies"), 1);
    }
    await shot(ann, "vendors-1-similar");
    await button("Cancel").focus();
    await ann.keyboard.press("Enter");
    await question().waitFor({ state: "detached" });
    assert(await focused(add.getByLabel("Name", { exact: true })), "cancelling returns to the name");
    assert.equal(await add.getByLabel("Name", { exact: true }).inputValue(), "Another Name", "nothing typed is lost");
    await ann.keyboard.press("Enter"); // sends the form again, and is no answer
    await question().waitFor();
    await ann.waitForTimeout(300);
    assert.equal(await total("companies"), 1, "Enter in a field does not save past the question");
    await button("Save as a new vendor").dblclick();
    await ann.waitForURL(/companies\/[0-9a-f-]{36}/);
    assert.equal(await total("companies"), 2);
    const [{ id: another }] = await sql("select id from public.companies where name = 'Another Name'");
    step("a similar vendor is shown by name and by website, by keyboard too, and can still be saved, once");

    await openAdd();
    await add.getByLabel("Name", { exact: true }).fill("techstaff");
    await button("Save vendor").click();
    await ann.getByText("You already have a company with that name and type.").waitFor();
    await question().getByRole("link", { name: /^Open TechStaff/ }).waitFor();
    assert.equal(await button("Save as a new vendor").count(), 0, "cannot be saved twice");
    assert(await focused(add.getByLabel("Name", { exact: true })));
    await open(`/app/companies/${another}`);
    await ann.getByText("Edit company details").click();
    const edit = formWith("Save changes");
    await edit.getByLabel("Name", { exact: true }).fill("TECHSTAFF LLC");
    await button("Save changes").click();
    await question().waitFor();
    assert.deepEqual(await sql("select name from public.companies where id = $1", [another]), [{ name: "Another Name" }]);
    await button("Save anyway").click();
    await edit.getByText("Saved.", { exact: true }).waitFor();
    assert.deepEqual(await sql("select name from public.companies where id = $1", [another]), [{ name: "TECHSTAFF LLC" }]);
    api.refuse((call) => call.includes("rpc/similar_companies"));
    await edit.getByLabel("Name", { exact: true }).fill("Third Name");
    await button("Save changes").click();
    await edit.getByRole("alert").filter({ hasText: /We couldn't check for a similar company\. Nothing was saved\. Try again\. Reference: [0-9a-f]{8}/ }).waitFor();
    assert.equal(await edit.getByLabel("Name", { exact: true }).inputValue(), "Third Name");
    api.refuse(null);
    step("exactly the same name is refused with a link, renaming asks too, and a failed check saves nothing");

    // ---- a recruiter who changes vendor
    const rita = await insert("contacts", { full_name: "Rita Verma", company_id: tech.id, email: "rita@techstaff.invalid", phone: "+1 (555) 010-7150" });
    const omar = await insert("contacts", { full_name: "Omar Diaz", company_id: tech.id });
    const newStaff = await insert("companies", { name: "NewStaff", kind: "vendor" });
    const job = await insert("jobs", { title: "BI Developer", end_client_id: await insert("companies", { name: "Big Bank", kind: "client" }) });
    const sent = await insert("submissions", { job_id: job, vendor_id: tech.id, recruiter_id: rita, status: "submitted", submitted_at: "2026-01-02T10:00:00Z", rate: 65 });
    const exception = await insert("submissions", { job_id: job, vendor_id: tech.id, recruiter_id: rita, status: "prospect", duplicate_of: sent, duplicate_reason: "The client asked again" });
    const old = await insert("submissions", { job_id: await insert("jobs", { title: "Old job" }), vendor_id: tech.id, status: "rejected", submitted_at: "2026-01-02T10:00:00Z" });
    await open(`/app/contacts/${rita}`);
    await ann.getByText("Edit contact details").click();
    await edit.getByLabel("Company", { exact: true }).selectOption({ label: "NewStaff" });
    await edit.getByText("Submissions they already handled keep their vendor. TechStaff stays in this person's history.").waitFor();
    await button("Save changes").click();
    await edit.getByText("Saved. 2 open submissions stay with TechStaff, and Rita Verma is still the recruiter.").waitFor();
    await ann.getByText(/Earlier vendors: TechStaff, until \w{3} \d+/).waitFor();
    const row = (page, id) => page.locator("main li").filter({ has: page.locator(`a[href="/app/submissions/${id}"]`) });
    assert.match(await row(ann, sent).innerText(), /BI Developer · Big Bank[^]*\$65\.00\/hr · Through TechStaff/);
    await row(ann, exception).getByText("Exception: 2nd submission", { exact: true }).waitFor();
    assert.match(await ann.getByRole("link", { name: "Review them" }).getAttribute("href"), new RegExp(`^/app/submissions\\?vendor=in:${tech.id}&recruiter=in:${rita}&`));
    assert.deepEqual(await sql("select distinct vendor_id from public.submissions"), [{ vendor_id: tech.id }]);
    await shot(ann, "vendors-2-moved");
    await open(`/app/companies/${tech.id}`);
    await ann.getByText("Submissions through TechStaff (3)").waitFor();
    await ann.getByText("2 jobs", { exact: true }).waitFor();
    assert.match(await row(ann, sent).innerText(), /Rita Verma \(now at NewStaff\)/);
    await row(ann, exception).getByText("New opportunity", { exact: true }).waitFor();
    await row(ann, old).getByText("Rejected").waitFor();
    await ann.getByText("Rita Verma moved from TechStaff to NewStaff.").waitFor();
    await ann.getByText(/· with Rita Verma/).waitFor();
    await open(`/app/companies/${newStaff}`);
    await ann.getByText("Submissions through NewStaff (0)").waitFor();
    await open(`/app/jobs/${job}`);
    // History entries can also link to these contacts and companies. Check each actual submission card.
    const assertSubmissionLinks = async (name, href) => {
      assert.equal(await ann.locator('main li[id^="submission-"]').count(), 2, "the job still has exactly two submissions");
      for (const id of [sent, exception]) {
        const link = ann.locator(`#submission-${id}`).getByRole("link", { name, exact: true });
        assert.equal(await link.count(), 1, `submission ${id} still names ${name}`);
        assert.equal(await link.getAttribute("href"), href);
      }
    };
    await assertSubmissionLinks("TechStaff", `/app/companies/${tech.id}`);
    step("a recruiter who changes vendor keeps the old submissions with the old vendor on every page, and both pages tell the story");

    await sql("update public.companies set kind = 'employer' where id = $1", [tech.id]);
    await insert("jobs", { title: "Job at the desk", end_client_id: tech.id });
    await open(`/app/companies/${tech.id}`);
    for (const text of ["Submissions through TechStaff (3)", "Jobs at TechStaff (1)", "Rita Verma moved from TechStaff to NewStaff."]) await ann.getByText(text).waitFor();
    await sql("update public.companies set kind = 'vendor' where id = $1", [tech.id]);
    step("a company shows submissions, jobs and activity also after its type changed");

    // ---- the recruiter of a sent submission
    const call = await insert("activities", { kind: "call", summary: "Talked about the rate", contact_id: rita, job_id: job });
    await open(`/app/contacts/${rita}`);
    await ann.getByText("Edit contact details").click();
    await ann.getByText(/so this contact cannot be deleted\. Archive it instead\./).waitFor();
    assert.equal(await formWith("Save changes").locator("xpath=following-sibling::*").getByRole("button").count(), 0);
    // A tab from before it was sent still has the button.
    await sql("update public.submissions set status = 'prospect', submitted_at = null where id = $1", [sent]);
    await open(`/app/contacts/${rita}`);
    await ann.getByText("Edit contact details").click();
    await sql("update public.submissions set status = 'submitted', submitted_at = '2026-01-02T10:00:00Z' where id = $1", [sent]);
    await button("Delete").last().click();
    await ann.locator("form").filter({ hasText: "Delete Rita Verma?" }).getByRole("button", { name: "Delete", exact: true }).click();
    await ann.getByRole("alert").filter({ hasText: /recruiter of a submission that was sent.*Archive this contact instead/ }).waitFor();
    assert.deepEqual(await sql("select contact_id from public.activities where id = $1", [call]), [{ contact_id: rita }], "the attempt takes nothing off the history");
    step("the recruiter of a sent submission cannot be deleted, is offered to be archived, and loses no activity");

    // ---- similar contacts
    await open("/app/contacts?who=recruiters");
    await ann.getByText("Add a recruiter").click();
    const person2 = formWith("Save contact");
    for (const [name, email, phone, reason] of [
      ["Someone Else", "RITA@techstaff.invalid", "", "same email"],
      ["Someone Else", "", "555.010.7150", "same phone"],
      ["rita  verma", "", "", "same name"],
      ["Rita Verma", "rita@techstaff.invalid", "555 010 7150", "same email and same phone and same name"],
    ]) {
      await person2.getByLabel("Name", { exact: true }).fill(name);
      await person2.getByLabel("Email").fill(email);
      await person2.getByLabel("Phone").fill(phone);
      await button("Save contact").click();
      await question().filter({ hasText: `Rita Verma · NewStaff · ${reason} · 2 submissions` }).waitFor();
    }
    await shot(ann, "vendors-3-similar-contact");
    const people = await total("contacts");
    await button("Save anyway").click();
    await ann.waitForURL(/contacts\/[0-9a-f-]{36}/);
    assert.equal(await total("contacts"), people + 1);
    await sql("delete from public.contacts where full_name = 'Rita Verma' and id <> $1", [rita]);
    step("a similar contact is found by email, by phone and by name, with the reason, and is never merged");

    // ---- archive
    await open(`/app/companies/${tech.id}`);
    await button("Archive").focus();
    await ann.keyboard.press("Enter");
    const asked = ann.getByText("Archive TechStaff? It leaves the vendor lists and pickers. Its 3 submissions, 1 job, 1 recruiter and history stay. 2 submissions are still open.");
    await asked.waitFor();
    await ann.setViewportSize({ width: 390, height: 800 });
    await shot(ann, "vendors-4-archive-phone");
    await ann.setViewportSize({ width: 1200, height: 900 });
    assert(await focused(button("Cancel")));
    await ann.keyboard.press("Enter");
    assert(await focused(button("Archive")));
    await ann.keyboard.press("Enter");
    api.refuse((c) => c.startsWith("PATCH /rest/v1/companies"));
    await button("Archive").click();
    await ann.getByRole("alert").filter({ hasText: /Nothing was changed\. .*Reference: [0-9a-f]{8}/ }).waitFor();
    api.refuse(null);
    await button("Archive").click();
    await ann.getByText(/^Archived on \w{3} \d+\.$/).waitFor();
    await until(() => focused(button("Bring back")), "the focus is at Bring back");
    await open("/app/companies?kind=vendor");
    assert.deepEqual(await names(), ["NewStaff", "TECHSTAFF LLC"]);
    // A closed menu changes with each arrow key, so nothing loads before the button.
    await ann.getByLabel("Show", { exact: true }).focus();
    await ann.getByLabel("Show", { exact: true }).selectOption("Archived");
    await ann.waitForTimeout(600);
    assert(!ann.url().includes("show="), "choosing alone loads nothing");
    assert.deepEqual(await names(), ["NewStaff", "TECHSTAFF LLC"]);
    await ann.keyboard.press("Tab");
    await ann.keyboard.press("Enter");
    await ann.getByRole("heading", { name: "Vendors (1)" }).waitFor();
    assert.deepEqual(await names(), ["TechStaff"]);
    await ann.locator("tbody").getByText("Archived", { exact: true }).waitFor();
    await until(() => ann.evaluate(() => document.activeElement?.id === "show"), "the focus is back at the menu");
    await ann.getByLabel("Show", { exact: true }).selectOption("All");
    await button("Go: Show").click();
    await ann.getByRole("heading", { name: "Vendors (3)" }).waitFor();
    await ann.goBack();
    await ann.getByRole("heading", { name: "Vendors (1)" }).waitFor();
    assert.equal(await ann.getByLabel("Show", { exact: true }).locator("option:checked").innerText(), "Archived", "after going back the menu says what is shown");
    await ann.goForward();
    await ann.getByRole("heading", { name: "Vendors (3)" }).waitFor();
    await shot(ann, "vendors-5-all");
    step("a vendor is archived after a question with the counts, a failure says so, and the list shows in use, archived or all");

    const offers = async (path, details, label) => {
      await open(path);
      if (details) await ann.getByText(details).first().click();
      return ann.locator("main form:visible").getByLabel(label, { exact: true }).last().locator("option:not([hidden])").allInnerTexts();
    };
    assert(!(await offers("/app/contacts", "Add a contact", "Company")).join().includes("TechStaff"));
    assert(!(await offers("/app/tasks", null, "Company (optional)")).join().includes("TechStaff"));
    assert((await offers(`/app/contacts/${omar}`, "Edit contact details", "Company")).includes("TechStaff (archived)"), "the saved choice stays");
    await edit.getByLabel("Title", { exact: true }).fill("Lead");
    await button("Save changes").click();
    await edit.getByText("Saved.", { exact: true }).waitFor();
    assert.deepEqual(await sql("select company_id, title from public.contacts where id = $1", [omar]), [{ company_id: tech.id, title: "Lead" }]);
    await open(`/app/jobs/${job}`);
    await assertSubmissionLinks("TechStaff", `/app/companies/${tech.id}`);
    await openAdd();
    await add.getByLabel("Name", { exact: true }).fill("TechStaff");
    await button("Save vendor").click();
    await question().getByText("Archived", { exact: true }).waitFor();
    await button("Bring back TechStaff").click();
    await ann.waitForURL(`${base}/app/companies/${tech.id}`);
    await button("Archive").waitFor();
    assert.deepEqual(await sql("select archived_at from public.companies where id = $1", [tech.id]), [{ archived_at: null }]);
    step("an archived vendor leaves the choices, a saved one stays chosen, and adding it again offers to bring it back");

    await open(`/app/contacts/${rita}`);
    await button("Archive").click();
    await ann.getByText("Archive Rita Verma? This person leaves the contact lists and pickers. Their 2 submissions and history stay. 2 submissions are still open.").waitFor();
    await button("Archive").click();
    await ann.getByText(/^Archived on /).waitFor();
    await open("/app/contacts?who=recruiters");
    assert.deepEqual(await names(), ["Omar Diaz"]);
    assert(!(await offers("/app/tasks", null, "Contact (optional)")).join().includes("Rita"));
    await open(`/app/jobs/${job}`);
    await assertSubmissionLinks("Rita Verma", `/app/contacts/${rita}`);
    await open(`/app/submissions/${sent}`);
    await ann.getByText("Edit submission").click();
    const submission = formWith("Save submission");
    assert((await submission.getByLabel("Recruiter").locator("option").allInnerTexts()).includes("Rita Verma (archived)"));
    assert.equal(await submission.getByLabel("Recruiter").inputValue(), rita);
    await submission.getByLabel("Next step").fill("Call on Monday");
    await submission.getByRole("button", { name: "Save submission" }).click();
    await submission.getByText("Saved.", { exact: true }).waitFor();
    assert.deepEqual(await sql("select distinct recruiter_id from public.submissions where job_id = $1", [job]), [{ recruiter_id: rita }], "saving does not drop an archived recruiter");
    const offered = async () => {
      await open(`/app/jobs/${job}`);
      return (await ann.locator("form:has([name=job_id]) select:is([name=vendor_id], [name=recruiter_id]) option:not([hidden])").allTextContents()).join();
    };
    assert(!(await offered()).includes("Rita"), "a new submission does not offer an archived recruiter");
    assert.match(await offered(), /Omar Diaz/);
    await sql("update public.companies set archived_at = now() where id = $1", [newStaff]);
    assert(!(await offered()).includes("NewStaff"), "nor an archived vendor");
    assert.match(await offered(), /TechStaff/);
    await sql("update public.companies set archived_at = null, relationship = 'avoid' where id = $1", [newStaff]);
    await open(`/app/jobs/${job}`);
    const adding = formWith("Add submission");
    if (!(await adding.isVisible())) await ann.getByText("Add a vendor submission").click();
    const warned = adding.getByText("You marked this vendor as do not use.");
    assert.equal(await warned.count(), 0);
    await adding.getByLabel("Vendor", { exact: true }).selectOption({ label: "NewStaff" });
    await warned.waitFor();
    await adding.getByRole("button", { name: "Add submission" }).click();
    await adding.getByText("Submission added.").waitFor();
    await adding.getByRole("link", { name: "Open it" }).click();
    await ann.waitForURL(/\/app\/submissions\/[0-9a-f-]{36}/);
    await ann.getByText("via NewStaff").first().waitFor();
    const [{ id: added }] = await sql("select id from public.submissions where vendor_id = $1", [newStaff]);
    assert(ann.url().includes(added), "the link leads to the new one");
    await sql("delete from public.submissions where id = $1", [added]);
    await sql("update public.companies set relationship = null where id = $1", [newStaff]);
    step("a vendor marked as do not use warns and does not block, and the message of a new submission links to it");

    await open(`/app/contacts/${rita}`);
    await button("Bring back").click();
    await button("Archive").waitFor();
    await until(() => focused(button("Archive")), "the focus is at Archive");
    step("a recruiter is archived and brought back the same way, and stays the recruiter of the submissions");

    // ---- tabs, and more than 1,000 records
    await insert("contacts", { full_name: "Hana Manager" });
    const [{ id: alone }] = await sql("insert into public.contacts (workspace_id, user_id, full_name, title) select $1, $2, 'Nia Alone', 'Sr Technical Recruiter' returning id", [workspace, annId]);
    await open("/app/contacts?who=recruiters");
    await ann.getByRole("link", { name: "Nia Alone" }).waitFor();
    assert.match(await ann.title(), /^Recruiters /);
    await open(`/app/contacts/${alone}`);
    assert.match(await ann.title(), /^Nia Alone /);
    await sql("delete from public.contacts where id = $1", [alone]);
    await open("/app/contacts?who=recruiters");
    await ann.getByText("1 contact is not at a vendor. Show all contacts").waitFor();
    await ann.getByRole("link", { name: "Show all contacts" }).click();
    await ann.getByRole("heading", { name: "All contacts (3)" }).waitFor();
    await sql("insert into public.companies (workspace_id, user_id, name, kind) select $1, $2, 'Bulk ' || lpad(n::text, 4, '0'), 'vendor' from generate_series(1, 1100) n", [workspace, annId]);
    await sql("insert into public.contacts (workspace_id, user_id, full_name, company_id) select $1, $2, 'Bulk person ' || lpad(n::text, 4, '0'), $3 from generate_series(1, 1100) n", [workspace, annId, newStaff]);
    await open("/app/companies?kind=vendor");
    await ann.getByRole("heading", { name: "Vendors (1,103)" }).waitFor();
    assert.equal((await names()).length, 50);
    await ann.getByText("1 to 50 of 1,103").waitFor();
    await ann.getByRole("link", { name: "Next" }).click();
    await ann.getByText("51 to 100 of 1,103").waitFor();
    assert.equal((await names())[0], "Bulk 0051");
    await open("/app/companies?kind=vendor&page=999");
    await ann.getByText("1,101 to 1,103 of 1,103").waitFor();
    // Name order is evaluated by PostgreSQL; mixed-case names can sort differently with another database collation.
    const lastPage = await names();
    assert.deepEqual([...lastPage].sort(), ["NewStaff", "TECHSTAFF LLC", "TechStaff"], "the clamped last page contains all three remaining vendors");
    const expectedLastPage = (await sql("select name from public.companies where workspace_id = $1 and kind = 'vendor' and archived_at is null order by name, id offset 1100", [workspace])).map((row) => row.name);
    assert.deepEqual(lastPage, expectedLastPage, "the last page follows database name order and has no missing or repeated vendors");
    await open("/app/contacts?who=recruiters");
    await ann.getByRole("heading", { name: "Recruiters (1,102)" }).waitFor();
    await ann.getByLabel("Sort by", { exact: true }).selectOption({ label: "Name, Z to A" });
    await button("Go: Sort by").click();
    await until(async () => (await names())[0] === "Rita Verma", "sorted in the database");
    await ann.getByRole("searchbox", { name: "Search contacts" }).fill("person 0777");
    await ann.keyboard.press("Enter");
    await ann.getByRole("heading", { name: "Recruiters (1)" }).waitFor();
    await ann.getByText("1 of 1,102 recruiters").waitFor();
    assert.match(ann.url(), /who=in:recruiters/, "the search keeps the tab");
    await button("Remove filter: Search: person 0777").click();
    await ann.getByRole("heading", { name: "Recruiters (1,102)" }).waitFor();
    await button("Filters").click();
    const panel = ann.getByRole("form", { name: "Filters" });
    assert.equal(await panel.getByText("Show", { exact: true }).count(), 0, "what the page has its own control for is not there twice");
    // 1,103 companies: the first 100 and "No company", and the search reaches the rest.
    const companies = panel.getByRole("group", { name: "Company" });
    const boxes = () => companies.getByRole("checkbox").count();
    assert.equal(await boxes(), 100);
    await companies.getByText(/^1,0\d\d more\. Type in Find to see them\.$/).waitFor();
    await shot(ann, "vendors-9-choices");
    await companies.getByRole("searchbox", { name: "Find in Company" }).fill("bulk 1099");
    assert.equal(await boxes(), 1);
    await companies.getByRole("checkbox", { name: "Bulk 1099" }).check();
    await companies.getByRole("searchbox", { name: "Find in Company" }).fill("");
    assert.equal(await boxes(), 101);
    assert(await companies.getByRole("checkbox", { name: "Bulk 1099" }).isChecked(), "a ticked one stays there");
    await panel.getByRole("button", { name: "Apply" }).click();
    await ann.getByText("0 of 1,102 recruiters").waitFor();
    // Before the scripts run the page has it too, ticked, and the search keeps the condition.
    const plain = await (await ann.request.get(ann.url())).text();
    assert.equal(plain.split('type="checkbox"').length - 1 < 130, true, "few checkboxes in the page itself");
    assert.match(plain, /<input[^>]*checked=""[^>]*>\s*<span[^>]*>Bulk 1099/);
    assert.match(plain, /<input type="hidden" name="company" value="in:[0-9a-f-]{36}"/);
    await ann.getByRole("list", { name: "Filters in use" }).getByRole("button", { name: /^Remove filter: Company/ }).click();
    await ann.getByRole("heading", { name: "Recruiters (1,102)" }).waitFor();
    await panel.getByLabel("Phone", { exact: true }).selectOption("filled");
    await panel.getByRole("button", { name: "Apply" }).click();
    await ann.getByRole("heading", { name: "Recruiters (1)" }).waitFor();
    assert.deepEqual(await names(), ["Rita Verma"]);
    await ann.getByRole("list", { name: "Filters in use" }).getByRole("button", { name: "Clear all" }).click();
    await ann.getByRole("heading", { name: "Recruiters (1,102)" }).waitFor();
    await button("Filters").click();
    await ann.getByText("Add a recruiter").click();
    await formWith("Save contact").getByLabel("Company", { exact: true }).selectOption({ label: "TechStaff" });
    await sql("delete from public.contacts where full_name like 'Bulk %'");
    await sql("delete from public.companies where name like 'Bulk %'");
    api.refuse((c) => c.startsWith("GET /rest/v1/company_list"));
    await ann.goto(`${base}/app/companies`);
    await ann.getByRole("heading", { name: "Something went wrong" }).waitFor();
    api.refuse(null);
    await open("/app/companies?kind=vendor&relationship=in:avoid&nonsense=1");
    await ann.getByRole("alert").filter({ hasText: "could not be used" }).waitFor();
    await ann.getByText("No matches", { exact: true }).waitFor();
    await open("/app");
    for (const [name, title] of [["Vendors", /^Vendors \(3\)$/], ["Recruiters", /^Recruiters \(2\)$/]]) {
      await ann.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
      await ann.getByRole("heading", { name: title }).waitFor();
      assert.deepEqual(await ann.locator('aside [aria-current="page"]').allTextContents(), [name]);
    }
    step("vendors and recruiters are searched, filtered, sorted and paged, and the menu opens their tabs");

    // ---- saved views
    const menu = (name) => ann.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
    const heading = (name) => ann.getByRole("heading", { name, exact: true }).waitFor();
    const shownView = () => ann.getByLabel("View", { exact: true }).locator("option:checked").innerText();
    const saveAs = async (name) => {
      await button("Save as a view").click();
      const form = formWith("Save view");
      await form.getByLabel("Name", { exact: true }).fill(name);
      await form.getByLabel("Open this first").check();
      await form.getByRole("button", { name: "Save view" }).dblclick();
      await ann.waitForURL((u) => /^[0-9a-f-]{36}$/.test(u.searchParams.get("view") ?? ""));
    };
    await menu("Vendors");
    await heading("Vendors (3)");
    assert.equal(await shownView(), "Vendors");
    assert.equal(await ann.getByText("Changed", { exact: true }).count(), 0, "the menu changed nothing");
    await ann.waitForFunction(() => document.title.startsWith("Vendors"));
    await ann.getByRole("link", { name: "End clients", exact: true }).click();
    await heading("End clients (1)");
    await ann.waitForFunction(() => document.title.startsWith("End clients"));
    await saveAs("My clients");
    await shot(ann, "vendors-7-view");
    await open("/app");
    await menu("Vendors");
    await heading("End clients (1)");
    assert.equal(await shownView(), "My clients (opens first)");
    await ann.getByRole("link", { name: "Vendors", exact: true }).last().click();
    await heading("Vendors (3)");
    await button("Update My clients").waitFor();
    for (const [address, title, name] of [["?kind=vendor", "Vendors (3)", "Vendors"], ["?view=all", "All companies (4)", "All companies"], ["?view=vendors", "Vendors (3)", "Vendors"], ["?kind=vendor&from=menu&q=new", "Vendors (1)", "Vendors"]]) {
      await open(`/app/companies${address}`);
      await heading(title);
      assert.equal(await shownView(), name, address);
    }
    await menu("Recruiters");
    await heading("Recruiters (2)");
    assert.equal(await shownView(), "Recruiters");
    step("a view of vendors opens first from the menu, a link with a condition wins, and Recruiters is not touched by it");

    const dates = ann.locator("form").filter({ has: ann.getByLabel("Period") });
    const note = ann.getByText("The date filter below is on. It is not part of a view");
    assert.equal(await note.count(), 0);
    await dates.getByLabel("Period").selectOption("last:30");
    await dates.getByRole("button", { name: "Apply" }).click();
    await note.waitFor();
    await saveAs("Newest recruiters");
    assert.deepEqual(await sql("select query from public.saved_views where page = 'contacts'"), [{ query: "who=in:recruiters&sort=-added" }], "with the order that the dates brought");
    await note.waitFor();
    await shot(ann, "vendors-8-dates");
    await dates.getByRole("button", { name: "Clear filter" }).click();
    await note.waitFor({ state: "detached" });
    await open("/app");
    await menu("Recruiters");
    await heading("Recruiters (2)");
    assert.equal(await shownView(), "Newest recruiters (opens first)");
    assert.equal(await ann.getByLabel("Sort by", { exact: true }).inputValue(), "-added");
    await open("/app/contacts?view=all");
    await heading("All contacts (3)");
    await ann.getByLabel("View", { exact: true }).focus();
    await ann.getByLabel("View", { exact: true }).selectOption({ label: "Newest recruiters (opens first)" });
    await ann.keyboard.press("Tab");
    await ann.keyboard.press("Enter");
    await heading("Recruiters (2)");
    api.refuse((c) => c.startsWith("GET /rest/v1/saved_views"));
    await ann.goto(`${base}/app/contacts`);
    await ann.getByRole("heading", { name: "Something went wrong" }).waitFor();
    api.refuse(null);
    step("a view of contacts says that the date filter is no part of it, keeps its order, and views that cannot be read are an error");
    step("lists and choices hold more than 1,000 records, and a failed read is an error, never an empty list");

    const long = "Vendor with a very long name for consulting and staffing services across North America";
    await sql("update public.companies set name = $2, relationship = 'avoid' where id = $1", [tech.id, long]);
    for (const width of [320, 360, 768]) {
      await ann.setViewportSize({ width, height: 800 });
      for (const path of ["/app/companies?kind=vendor", "/app/companies", `/app/companies/${tech.id}`, "/app/contacts?who=recruiters", `/app/contacts/${rita}`]) {
        await open(path);
        await ann.locator("main details").evaluateAll((all) => all.forEach((d) => (d.open = true)));
        assert.equal(await ann.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${path} fits ${width}`);
        if (await button("Save as a view").count()) {
          await button("Save as a view").click();
          assert.equal(await ann.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${path} with the form for a view fits ${width}`);
        }
        const search = ann.getByLabel(/^Search (companies|contacts)$/);
        if (await search.count()) assert((await search.boundingBox()).width >= 150, `${path}: the search field is usable at ${width}`);
        await shot(ann, `vendors-6-${width}${path.replace(/[0-9a-f-]{36}/, "one").replace(/[/?=]/g, "-")}`);
      }
    }
    step("the pages fit a phone, also with long names and open forms");

    const bob = await person();
    await bob.goto(`${base}/signup`);
    await signUp(bob, "Bob");
    await bob.getByRole("heading", { name: /^Welcome/ }).waitFor();
    for (const path of [`/app/companies/${tech.id}`, `/app/contacts/${rita}`]) {
      await bob.goto(base + path);
      await bob.getByRole("heading", { name: "Not found" }).waitFor();
    }
    await open("/app/companies?show=all", bob);
    await bob.getByRole("heading", { name: "All companies (0)" }).waitFor();
    assert.equal(await bob.getByText("My clients").count(), 0);
    const first = bob.locator("form").filter({ has: bob.getByRole("button", { name: "Save company" }) });
    if (!(await first.isVisible())) await bob.getByText("Add a company").click();
    await first.getByLabel("Name", { exact: true }).fill("NewStaff");
    await bob.getByRole("button", { name: "Save company" }).click();
    await bob.waitForURL(/companies\/[0-9a-f-]{36}/);

    const [mine] = await sql("select workspace_id, user_id from public.companies where id = $1", [bob.url().match(/companies\/([0-9a-f-]{36})/)[1]]);
    await sql("insert into public.contacts (workspace_id, user_id, full_name) values ($1, $2, 'Bo Only')", [mine.workspace_id, mine.user_id]);
    await sql("update public.companies set archived_at = now() where workspace_id = $1", [mine.workspace_id]);
    await sql("update public.contacts set archived_at = now() where workspace_id = $1", [mine.workspace_id]);
    const archived = bob.getByRole("main").getByText("All are archived", { exact: true });
    // Also from a tab without any: there is an archived record, only of another kind.
    for (const [path, title] of [["/app/companies", "All companies (1)"], ["/app/companies?kind=vendor", /^(Vendors|All companies) \(1\)$/], ["/app/companies?kind=employer", "All companies (1)"], ["/app/contacts?view=all", "All contacts (1)"], ["/app/contacts?who=recruiters", "All contacts (1)"]]) {
      await open(path, bob);
      await archived.waitFor().catch(async () => assert.fail(`${path}: ${await bob.getByRole("main").innerText()}`));
      assert.equal(await bob.getByText(/^No (companies|contacts) yet$/).count(), 0);
      await bob.setViewportSize({ width: 320, height: 700 });
      assert((await bob.evaluate(() => document.documentElement.scrollWidth)) <= 320, `${path} fits on 320 px`);
      if (path === "/app/companies") await shot(bob, "vendors-10-all-archived");
      await bob.setViewportSize({ width: 1200, height: 900 });
      await bob.getByRole("link", { name: "Show the archived one" }).click();
      await bob.getByRole("heading", { name: title }).waitFor();
    }
    await open("/app/companies?q=nothing-like-it", bob);
    await bob.getByText("No matches", { exact: true }).waitFor();
    assert.equal(await archived.count(), 0, "a search that finds nothing says so");
    step("when everything is archived the lists say so, with a link, and do not claim there is nothing");
    step("another person sees none of it, and is not told about it either");
  },
  { companies: false },
);
