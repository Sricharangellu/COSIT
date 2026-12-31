// The submissions table: filters, chips, sorting, pages, saved views, changes to several, and the file. Then the same filters for jobs. With
// the job search off, as at launch, and on. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInBrowser } from "./harness.mjs";

const PATH = "/app/submissions";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
const plus = (days) => new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

for (const jobSearch of [false, true]) await runInBrowser(
  `Filters test, job search ${jobSearch ? "on" : "off"}`,
  async ({ api, base, person, shot, signUp, step }) => {
    const sql = async (text, values) => (await api.pool.query(text, values)).rows;
    const join = async (name) => {
      const page = await person({ timezoneId: "America/Chicago", acceptDownloads: true });
      await page.goto(`${base}/signup`);
      await signUp(page, name);
      await page.getByRole("heading", { name: /^Welcome/ }).waitFor();
      const [me] = await sql("select w.id as workspace_id, w.created_by as user_id from public.workspaces w join auth.users u on u.id = w.created_by where u.email = $1", [`${name.toLowerCase()}@test.invalid`]);
      const insert = async (table, values) => {
        const all = { ...me, ...values };
        const names = Object.keys(all);
        return (await sql(`insert into public.${table} (${names}) values (${names.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(all)))[0].id;
      };
      return { page, me, insert };
    };
    const until = async (check, what) => {
      for (let i = 0; !(await check()); i++) {
        assert(i < 80, `${what} within 8 seconds`);
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    const ann = await join("Ann");
    const { page, insert } = ann;
    const open = async (address, on = page) => {
      await on.goto(`${base}${address}`);
      await on.locator("main h1").first().waitFor();
    };
    const count = (text, on = page) => on.locator("#list-count").filter({ hasText: new RegExp(`^${text}$`) }).waitFor();
    const titles = () => page.locator("tbody th a").allInnerTexts();
    const ids = () => page.locator("tbody th a").evaluateAll((all) => all.map((a) => a.pathname.split("/").pop()));
    const focus = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent);
    const download = async (link) => {
      const [file] = await Promise.all([page.waitForEvent("download"), link.click()]);
      return { name: file.suggestedFilename(), lines: (await readFile(await file.path(), "utf8")).replace(/^\uFEFF/, "").trimEnd().split("\r\n") };
    };

    await open(PATH);
    await page.getByText("No submissions yet", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: /^Filters/ }).count(), 0, "no filters without records");
    step("without submissions the page says how to add one");

    // PRD 7.4: each of the others misses exactly one condition.
    const [a, b, c] = [await insert("companies", { name: "Vendor A", kind: "vendor" }), await insert("companies", { name: "Vendor B", kind: "vendor" }), await insert("companies", { name: "Vendor C", kind: "vendor" })];
    const add = async (title, values = {}) => {
      const job_id = await insert("jobs", { title });
      return insert("submissions", { job_id, vendor_id: a, status: "submitted", submitted_at: `${plus(-10)}T18:00:00Z`, rate: 70, rate_unit: "hourly", rtr: "signed", rtr_expires_on: plus(20), follow_up_on: plus(-2), ...values });
    };
    const first = await add("Data Engineer");
    const second = await add("Senior data engineer", { vendor_id: b, status: "interviewing", rate: 65.01, rtr_expires_on: today, follow_up_on: plus(-1) });
    const third = await add("Data Engineer II", { status: "screening", rtr_expires_on: plus(30) });
    await add("Vendor C, Data Engineer", { vendor_id: c });
    await add("Offer, Data Engineer", { status: "offer" });
    await add("Exactly 65, Data Engineer", { rate: 65 });
    await add("Yearly, Data Engineer", { rate: 150_000, rate_unit: "annual" });
    await add("No rate, Data Engineer", { rate: null });
    await add("Expired, Data Engineer", { rtr_expires_on: plus(-1) });
    await add("In 31 days, Data Engineer", { rtr_expires_on: plus(31) });
    await add("Follow up today, Data Engineer", { follow_up_on: today });
    await add("No follow-up, Data Engineer", { follow_up_on: null });
    await add("Java developer");
    const all = 13;

    await open(PATH);
    await count(`${all} submissions`);
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    const panel = page.getByRole("form", { name: "Filters" });
    const field = (key) => panel.locator(`[data-field="${key}"]`);
    await field("title").getByLabel("Title", { exact: true }).selectOption({ label: "contains" });
    await field("title").getByLabel("Title: text").fill("data engineer");
    await field("vendor").getByLabel("Vendor A").check();
    await field("vendor").getByLabel("Vendor B").check();
    await field("stage").getByLabel("Submitted", { exact: true }).check();
    await field("stage").getByLabel("Interview", { exact: true }).check();
    await field("rate").getByLabel("Rate", { exact: true }).selectOption("above");
    assert.equal(await field("rate").getByLabel("Rate type").inputValue(), "hourly", "an amount comes with its unit");
    await field("rtr_expires").getByLabel("RTR expires", { exact: true }).selectOption({ label: "In the next 30 days" });
    await field("follow_up").getByLabel("Follow-up", { exact: true }).selectOption("overdue");
    await panel.getByRole("button", { name: "Apply" }).click();
    await field("rate").getByRole("alert").waitFor();
    assert(new URL(page.url()).search === "", "nothing changes while a field is wrong");
    await field("rate").getByLabel("Rate: amount").fill("65");
    await shot(page, `filters-1-panel${jobSearch ? "-js" : ""}`);
    await panel.getByRole("button", { name: "Apply" }).click();
    await count(`3 of ${all} submissions`);
    assert.equal(await focus(), "list-count", "the focus goes to the count");
    assert.deepEqual(new Set(await ids()), new Set([first, second, third]));
    step("the example of PRD 7.4 finds exactly the right rows, also at the edges of rate and dates");

    const filtered = new URL(page.url());
    const chips = page.getByRole("list", { name: "Filters in use" });
    const labels = (await chips.getByRole("listitem").locator("span:first-child").allInnerTexts()).filter((t) => t !== "×");
    assert(labels.includes("Vendor: Vendor A or Vendor B"), labels.join(" | "));
    await page.getByRole("button", { name: /^Job title/ }).click();
    await until(async () => (await titles()).join() === "Data Engineer,Data Engineer II,Senior data engineer", "sorted by title");
    assert.equal(await page.locator("th[aria-sort]").getAttribute("aria-sort"), "ascending");
    assert.equal(await page.locator("th[aria-sort]").count(), 1);
    await page.getByRole("button", { name: /^Job title/ }).click();
    await until(async () => (await titles())[0] === "Senior data engineer", "sorted the other way");
    const sorted = page.url();
    assert(sorted.includes("rtr_expires="), "sorting keeps the filters");
    await page.getByRole("link", { name: "Data Engineer", exact: true }).click();
    await page.waitForURL((u) => u.pathname === `${PATH}/${first}`);
    assert.equal(new URL(page.url()).searchParams.get("from"), sorted.replace(base, ""), "the submission knows the way back");
    await page.goBack();
    await count(`3 of ${all} submissions`);
    assert.equal(page.url(), sorted);
    await page.reload();
    await count(`3 of ${all} submissions`);
    assert.equal(new URL(await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Board" }).getAttribute("href"), base).searchParams.get("rate"), "above:65", "the board gets the same filters");
    step("filters and sorting are in the address: they survive opening a submission, going back and loading again");

    const removes = chips.getByRole("button", { name: /^Remove filter/ });
    const n = await removes.count();
    await removes.first().focus();
    for (let left = n; left > 0; left--) {
      const following = left > 1 ? await removes.nth(1).getAttribute("aria-label") : null;
      await page.keyboard.press("Enter");
      await until(async () => (await removes.count()) === left - 1, "the chip is gone");
      await until(async () => (await focus()) === (following ? await removes.first().getAttribute("id") : "filter-button"), "the focus is on the next chip, or on Filters");
    }
    await count(`${all} submissions`);
    assert.equal(await page.locator("#list-count").getAttribute("role"), "status");
    step("each chip can be removed with the keyboard, and the count is announced");

    await open(`${PATH}?stage=in:submitted,nonsense&rate=min:abc&colour=in:red`);
    const notice = page.locator("main").getByRole("alert").filter({ hasText: "Status" });
    await notice.waitFor();
    assert.match(await notice.innerText(), /Rate/);
    const refused = await page.request.get(`${base}${PATH}/export?rate=min:abc`);
    assert.equal(refused.status(), 400);
    assert.match(await refused.text(), /^No file was made.*Rate/);
    step("conditions that cannot be used are named, and no file is made without them");

    await open(`${PATH}?sort=rate&view=all`);
    assert.equal((await titles()).at(-1), "No rate, Data Engineer");
    await open(`${PATH}?sort=-rate&view=all`);
    assert.equal((await titles()).at(-1), "No rate, Data Engineer");
    step("empty values are last in both directions");

    // ---- Saved views
    await page.goto(filtered.href);
    await count(`3 of ${all} submissions`);
    await page.getByRole("button", { name: "Save as a view" }).click();
    const saving = page.locator("form").filter({ has: page.getByRole("button", { name: "Save view" }) });
    await saving.getByLabel("Name").fill("Overdue at A and B");
    await saving.getByLabel("Open this first").check();
    await saving.getByRole("button", { name: "Save view" }).dblclick();
    await page.waitForURL((u) => /^[0-9a-f-]{36}$/.test(u.searchParams.get("view") ?? ""));
    const [view, ...more] = await sql("select * from public.saved_views");
    assert.equal(more.length, 0, "a double click saves one");
    assert.equal(view.is_default, true);
    assert.equal(view.user_id, ann.me.user_id);
    await open(PATH);
    await count(`3 of ${all} submissions`);
    assert.equal(await page.getByLabel("View", { exact: true }).locator("option:checked").innerText(), "Overdue at A and B (opens first)");
    await open(`${PATH}?view=all`);
    await count(`${all} submissions`);
    await open(`${PATH}?stage=in:offer`);
    await count(`1 of ${all} submissions`);
    step("a default view opens first; all, and a link with filters, open what they say");

    await open(`${PATH}?view=${view.id}`);
    await page.getByRole("button", { name: /^Remove filter: Vendor/ }).click();
    await count(`4 of ${all} submissions`);
    await page.getByText("Changed", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Update Overdue at A and B" }).click();
    await page.getByRole("status").filter({ hasText: "View updated." }).waitFor();
    await until(async () => !(await sql("select query from public.saved_views"))[0].query.includes("vendor="), "the view is saved again");
    await until(async () => (await page.getByText("Changed", { exact: true }).count()) === 0, "it is no longer changed");
    await shot(page, `filters-2-view${jobSearch ? "-js" : ""}`);
    await page.getByRole("button", { name: "Save as a view" }).click();
    await saving.getByLabel("Name").fill("overdue at a and b");
    await saving.getByRole("button", { name: "Save view" }).click();
    await saving.getByText("You already have a view with this name.").first().waitFor();
    assert.equal(await saving.getByLabel("Name").inputValue(), "overdue at a and b", "what was typed stays");
    api.refuse((call) => call.startsWith("POST /rest/v1/saved_views"));
    await saving.getByLabel("Name").fill("Another");
    await saving.getByRole("button", { name: "Save view" }).click();
    await saving.getByRole("alert").first().waitFor();
    assert.equal(await saving.getByLabel("Name").inputValue(), "Another");
    api.refuse(null);
    await saving.getByRole("button", { name: "Cancel" }).click();
    step("a view can be updated; a name used twice and a failed save are said, and what was typed stays");

    const bob = await join("Bob");
    const bobs = await bob.insert("submissions", { job_id: await bob.insert("jobs", { title: "Secret of Bob" }), status: "submitted", submitted_at: "2026-01-02T18:00:00Z" });
    await open(`${PATH}?view=${view.id}`, bob.page);
    await count("1 submission", bob.page);
    await bob.page.getByRole("alert").filter({ hasText: "View" }).waitFor();
    assert.equal(await bob.page.getByText("Overdue at A and B").count(), 0);
    const foreign = await page.request.get(`${base}${PATH}/export?ids=${bobs}`);
    assert.equal(foreign.status(), 409);
    assert(!(await foreign.text()).includes("Secret"));
    const [{ id: bobsJob }] = await sql("select id from public.jobs where title = 'Secret of Bob'");
    const foreignJob = await page.request.get(`${base}/app/jobs/export?ids=${bobsJob}`);
    assert.equal(foreignJob.status(), 409);
    assert(!(await foreignJob.text()).includes("Secret"));
    const [own] = await sql("select id, title from public.jobs where workspace_id = $1 limit 1", [ann.me.workspace_id]);
    const ownJob = await page.request.get(`${base}/app/jobs/export?ids=${own.id}`);
    assert.equal(ownJob.status(), 200);
    assert((await ownJob.text()).includes(own.title), "her own job is in the file");
    await page.getByText("Manage views").click();
    await page.getByRole("button", { name: "Rename Overdue at A and B" }).click();
    await page.getByLabel("New name").fill("Late ones");
    await page.getByRole("button", { name: "Save name" }).click();
    await page.getByRole("button", { name: "Delete Late ones" }).click();
    await page.getByText("Delete the view Late ones? Your records stay.").waitFor();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.waitForURL((u) => u.searchParams.get("view") === "all");
    await count(`${all} submissions`);
    assert.equal((await sql("select 1 from public.saved_views")).length, 0);
    step("views and records of someone else are not reachable; rename and delete lead back to everything");

    // ---- Several at once
    const offer = page.getByLabel("Select Offer, Data Engineer via Vendor A");
    await open(`${PATH}?sort=title&view=all`);
    for (const t of ["Data Engineer via Vendor A", "Java developer via Vendor A"]) await page.locator("table").getByLabel(`Select ${t}`, { exact: true }).check();
    await page.locator("table").getByLabel("Select Offer, Data Engineer via Vendor A").check();
    const bar = page.getByRole("region", { name: "Selected submissions" });
    await bar.getByText("3 selected").waitFor();
    await bar.getByRole("button", { name: "Change status" }).click();
    assert.deepEqual(await bar.getByLabel("New status").locator("option").allInnerTexts(), ["Vendor contacted", "RTR pending", "Rejected", "Withdrawn"]);
    await bar.getByText("Other statuses need a date or a decision").waitFor();
    await bar.getByLabel("New status").selectOption("withdrawn");
    await bar.getByRole("button", { name: "Continue" }).click();
    await bar.getByText("Withdraw 3 submissions?").waitFor();
    assert.match(await bar.innerText(), /Java developer via Vendor A.*COSIT does not send anything/s);
    await shot(page, `filters-3-bulk${jobSearch ? "-js" : ""}`);
    await sql("update public.submissions set status = 'accepted' where status = 'offer'"); // meanwhile, in another tab
    await bar.getByRole("button", { name: "Withdraw 3 submissions" }).dblclick();
    const result = page.getByRole("status").filter({ hasText: "2 submissions withdrawn. 1 was not changed:" });
    await result.waitFor();
    assert.match(await result.innerText(), /Offer, Data Engineer via Vendor A: its status changed to Hired meanwhile/);
    assert(await result.evaluate((el) => el === document.activeElement), "the focus is on the result");
    assert(await page.locator("table").locator(offer).isChecked(), "the one that failed stays selected");
    await bar.getByText("1 selected").waitFor();
    assert.deepEqual(await sql("select count(*)::int as n from public.submissions where status = 'withdrawn'"), [{ n: 2 }]);
    await bar.getByRole("button", { name: "Change status" }).click();
    await bar.getByLabel("New status").selectOption("rtr_pending");
    await bar.getByRole("button", { name: "Continue" }).click();
    await bar.getByRole("button", { name: "Move 1 submission" }).click();
    await page.getByRole("status").filter({ hasText: "Nothing was saved. 1 was not changed:" }).waitFor();
    step("a change to several lists what was not changed and why, and is saved once");

    await page.locator("table").getByLabel("Select Java developer via Vendor A").check();
    await page.locator("table").getByLabel("Select Expired, Data Engineer via Vendor A").check();
    await bar.getByRole("button", { name: "Set follow-up date" }).click();
    await bar.getByLabel("Follow up on").fill(plus(5));
    api.refuse((call) => call.startsWith("PATCH /rest/v1/submissions"));
    await bar.getByRole("button", { name: "Set for 3 submissions" }).click();
    await page.getByRole("status").filter({ hasText: "Nothing was saved." }).filter({ hasText: "could not be saved" }).waitFor();
    api.refuse(null);
    await bar.getByRole("button", { name: "Set follow-up date" }).click();
    await bar.getByLabel("Follow up on").fill(plus(5));
    await bar.getByRole("button", { name: "Set for 3 submissions" }).click();
    await page.getByRole("status").filter({ hasText: "Follow-up date set for 1 submission. 2 were not changed:" }).waitFor();
    assert.deepEqual(await sql("select count(*)::int as n from public.submissions where follow_up_on = $1", [plus(5)]), [{ n: 1 }]);
    const chosen = await download(bar.getByRole("link", { name: "Export selected" }));
    assert.equal(chosen.lines.length, 3);
    await page.getByRole("button", { name: /^Job title/ }).click();
    await until(async () => (await bar.count()) === 0, "another order clears the selection");
    step("a follow-up date for several, a failed save, and a file of the selected ones");

    // ---- Columns and the file
    await page.getByRole("button", { name: /^Columns/ }).or(page.getByText("Columns", { exact: true })).first().click();
    await page.getByLabel("Next step").check();
    await page.locator("thead").getByText("Next step").waitFor();
    await sql("update public.submissions set next_step = '=1+1' where id = $1", [first]);
    const file = await download(page.getByRole("link", { name: "Export CSV" }));
    assert.equal(file.name, `cosit-submissions-${today}.csv`);
    assert.equal(file.lines.length, all + 1);
    assert(file.lines[0].includes('"Next step"') && file.lines[0].includes('"Exception reason"'), file.lines[0]);
    assert(file.lines.some((l) => l.includes(`"'=1+1"`)), "a formula stays text");
    api.refuse((call) => call.includes("/submission_list"));
    await page.getByRole("link", { name: "Export CSV" }).click();
    await page.getByRole("alert").filter({ hasText: "The export did not work. No file was saved. Try again." }).waitFor();
    await page.goto(`${base}${PATH}?view=all`);
    await page.getByRole("heading", { name: "Something went wrong" }).waitFor();
    assert.equal(await page.getByText("No submissions yet").count(), 0, "a failed load is no empty list");
    api.refuse(null);
    const anon = await person();
    await anon.goto(`${base}${PATH}/export`);
    await anon.waitForURL(/\/login/);
    await anon.goto(`${base}/app/jobs/export`);
    await anon.waitForURL(/\/login/);
    step("the file has the chosen columns, is safe to open, and a failure is said instead of half a file");

    // ---- More than 1,000
    await sql(
      `with j as (insert into public.jobs (workspace_id, user_id, title) select $1, $2, 'Bulk ' || lpad(n::text, 4, '0') from generate_series(1, 1234) n returning id)
       insert into public.submissions (workspace_id, user_id, job_id, vendor_id) select $1, $2, id, $3 from j`,
      [ann.me.workspace_id, ann.me.user_id, c],
    );
    await open(`${PATH}?title=has:bulk&sort=title&view=all`);
    await count(`1,234 of 1,247 submissions`);
    const pages = page.getByRole("navigation", { name: "Pages" });
    await pages.getByText("1 to 50 of 1,234").waitFor();
    await pages.getByRole("link", { name: "Next" }).click();
    await pages.getByText("51 to 100 of 1,234").waitFor();
    assert.equal((await titles())[0], "Bulk 0051");
    await open(`${PATH}?title=has:bulk&sort=title&view=all&page=999`);
    await pages.getByText("1,201 to 1,234 of 1,234").waitFor();
    assert.equal((await titles()).at(-1), "Bulk 1234");
    const big = await download(page.getByRole("link", { name: "Export CSV" }));
    assert.equal(big.lines.length, 1235);
    assert.equal(new Set(big.lines).size, 1235);
    step("more than 1,000 matches are counted, paged and exported completely");

    // ---- Phone
    await page.setViewportSize({ width: 320, height: 700 });
    await sql("update public.jobs set title = repeat('Verylongtitlewithoutspaces', 6) where title = 'Java developer'");
    await open(`${PATH}?title=hasnt:bulk&view=all`);
    const phone = page.getByRole("list", { name: "Submissions" });
    await phone.getByRole("listitem").first().waitFor();
    assert(!(await page.locator("table").isVisible()));
    const fits = async (what) => assert((await page.evaluate(() => document.documentElement.scrollWidth)) <= 320, `${what} fits on 320 px`);
    await fits("the list");
    await page.getByLabel("Sort by", { exact: true }).selectOption({ label: "Job title, A to Z" });
    await page.getByRole("button", { name: "Go: Sort by" }).click();
    await until(async () => (await phone.getByRole("link").first().innerText()) === "Data Engineer", "sorted on a phone");
    await phone.getByRole("checkbox").first().check();
    await bar.waitFor();
    assert((await bar.boundingBox()).y > (await phone.boundingBox()).y, "the bar is below the list");
    await bar.getByRole("button", { name: "Change status" }).click();
    await fits("the bar");
    await shot(page, `filters-4-phone${jobSearch ? "-js" : ""}`);
    await page.getByRole("button", { name: /^Filters/ }).click();
    await fits("the panel");
    await shot(page, `filters-5-phone-panel${jobSearch ? "-js" : ""}`);
    await panel.getByRole("button", { name: "Apply" }).click();
    await until(async () => !(await panel.isVisible()), "the panel closes on a phone");
    step("everything works and fits on a phone of 320 px");

    // ---- Jobs
    await page.setViewportSize({ width: 1200, height: 900 });
    await insert("jobs", { title: "Closed one", status: "closed", location: "Austin" });
    await open("/app/jobs?status=all");
    await count("1,248 jobs");
    await open("/app/jobs");
    await count("1,247 of 1,248 jobs");
    await page.getByRole("navigation", { name: "Pages" }).getByText("1 to 50 of 1,247").waitFor();
    if (jobSearch) assert.equal(await page.getByLabel("Sort by", { exact: true }).locator("option:checked").innerText().then((t) => t.startsWith("Best match")), true);
    await page.getByRole("button", { name: /^Filters/ }).click();
    await panel.getByRole("button", { name: "Clear all" }).click();
    await count("1,248 jobs");
    await field("location").getByLabel("Location", { exact: true }).selectOption({ label: "contains" });
    await field("location").getByLabel("Location: text").fill("austin");
    await panel.getByRole("button", { name: "Apply" }).click();
    await count("1 of 1,248 jobs");
    assert.deepEqual(await page.locator("main ul.grid > li").allInnerTexts().then((x) => x.map((t) => t.split("\n")[0])), ["Closed one"]);
    const jobs = await download(page.getByRole("link", { name: "Export CSV" }));
    assert.equal(jobs.name, `cosit-jobs-${today}.csv`);
    assert.equal(jobs.lines.length, 2);
    assert.equal(/Stage|Best match/.test(jobs.lines[0]), jobSearch && !jobs.lines[0].includes("Best match"));
    await shot(page, `filters-6-jobs${jobSearch ? "-js" : ""}`);
    step("jobs have the same filters, count, pages and file");

    if (jobSearch) {
      const before = page.url().replace(base, "");
      const { workspace_id } = ann.me;
      await sql("insert into public.search_preferences (workspace_id, roles, years_experience) values ($1, '{Data Engineer}', 6) on conflict (workspace_id) do update set roles = excluded.roles, years_experience = 6", [workspace_id]);
      await sql("insert into public.profile_facts (workspace_id, kind, title, confirmed_at) values ($1, 'skill', 'Python', now())", [workspace_id]);
      for (const [title, skills, min_years, created_at] of [["Data Engineer", ["Python"], 5, "2026-01-01"], ["Accountant", ["Excel"], 20, "2026-01-02"], ["Senior Data Engineer", ["Python", "Excel"], 5, "2026-01-03"]])
        await insert("jobs", { title, skills, min_years, created_at, location: "Boston" });
      const shown = () => page.locator("main ul.grid > li").allInnerTexts().then((x) => x.map((t) => t.split("\n")[0]));
      await open("/app/jobs?location=has:boston");
      const best = await shown();
      assert.deepEqual([best.length, best[2]], [3, "Accountant"], "the page starts with the best match, not the newest");
      assert.deepEqual((await download(page.getByRole("link", { name: "Export CSV" }))).lines.slice(1).map((l) => l.split(",")[0].replaceAll(`"`, "")), best);
      await open("/app/jobs?location=has:boston&sort=title");
      assert.deepEqual(await shown(), ["Accountant", "Data Engineer", "Senior Data Engineer"]);
      assert.deepEqual((await download(page.getByRole("link", { name: "Export CSV" }))).lines.slice(1).map((l) => l.split(",")[0].replaceAll(`"`, "")), await shown());
      await sql("delete from public.jobs where location = 'Boston'");
      await open(before);
      step("the file of jobs has the order of the page, also by best match");
    }

    const shownView = () => page.getByLabel("View", { exact: true }).locator("option:checked").innerText();
    const menu = (name) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
    assert.equal(await shownView(), "All jobs");
    await page.getByText("Changed", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Save as a view" }).click();
    api.refuse((call) => call.startsWith("POST /rest/v1/saved_views"));
    await saving.getByLabel("Name").fill("Austin");
    await saving.getByLabel("Open this first, when you choose Jobs in the menu").check();
    await saving.getByRole("button", { name: "Save view" }).click();
    await saving.getByRole("alert").first().waitFor();
    assert.equal(await saving.getByLabel("Name").inputValue(), "Austin");
    assert(await saving.getByLabel("Open this first").isChecked(), "a failed save keeps the choice too");
    api.refuse(null);
    await saving.getByRole("button", { name: "Save view" }).dblclick();
    await page.waitForURL((u) => /^[0-9a-f-]{36}$/.test(u.searchParams.get("view") ?? ""));
    assert.deepEqual(await sql("select page, name, query, is_default from public.saved_views"), [{ page: "jobs", name: "Austin", query: `location=has:austin${jobSearch ? "" : "&sort=-added"}`, is_default: true }]);
    await open("/app");
    await menu("Jobs");
    await count("1 of 1,248 jobs");
    assert.equal(await shownView(), "Austin (opens first)");
    await shot(page, `filters-7-jobs-view${jobSearch ? "-js" : ""}`);
    assert.equal((await download(page.getByRole("link", { name: "Export CSV" }))).lines.length, 2, "the file holds the view");
    for (const [address, found, name] of [["?status=all", "1,248 jobs", "All jobs"], ["?view=all", "1,248 jobs", "All jobs"], ["?status=open", "1,247 of 1,248 jobs", "Open jobs"], ["?view=all&title=has:bulk", "1,234 of 1,248 jobs", "All jobs"]]) {
      await open(`/app/jobs${address}`);
      await count(found);
      assert.equal(await shownView(), name, address);
    }
    await open("/app/jobs");
    await page.getByRole("navigation", { name: "Job status" }).getByRole("link", { name: "Closed", exact: true }).click();
    await page.getByRole("button", { name: "Update Austin" }).click();
    await page.getByRole("status").filter({ hasText: "View updated." }).waitFor();
    await until(async () => (await sql("select query from public.saved_views"))[0].query.includes("status=in:closed"), "the view is saved again");
    await page.getByText("Manage views").click();
    await page.getByRole("button", { name: "Rename Austin" }).click();
    await page.getByLabel("New name").fill("Closed in Austin");
    await page.getByRole("button", { name: "Save name" }).click();
    await page.getByRole("button", { name: /^Do not open first/ }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("status").filter({ hasText: "The list opens as usual again." }).waitFor();
    await menu("Jobs");
    await count("1,247 of 1,248 jobs");
    assert.equal(await shownView(), "Open jobs");
    assert.equal(await page.getByText("Changed", { exact: true }).count(), 0);
    await page.setViewportSize({ width: 320, height: 700 });
    await page.getByRole("button", { name: "Save as a view" }).click();
    await fits("jobs with the form for a view");
    await shot(page, `filters-8-jobs-phone${jobSearch ? "-js" : ""}`);
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.getByLabel("View", { exact: true }).selectOption({ label: "Closed in Austin" });
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await count("1 of 1,248 jobs");
    if (!(await page.getByRole("button", { name: "Delete Closed in Austin" }).isVisible())) await page.getByText("Manage views").click();
    await page.getByRole("button", { name: "Delete Closed in Austin" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.waitForURL((u) => u.searchParams.get("view") === "all");
    await count("1,248 jobs");
    await open("/app/jobs", bob.page);
    await count("1 of 1 job", bob.page);
    assert.equal(await bob.page.getByText("Austin").count(), 0);
    step("views of jobs: saved, opened first by the menu but not by a link with a condition, updated, renamed, deleted");
  },
  { companies: false, jobSearch },
);
