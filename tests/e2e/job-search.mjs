// Stages before applying, the Today page and the wider dashboard. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser(
  "Job search test",
  async ({ api, base, person, shot, signUp, step }) => {
    const sql = async (text, values) => (await api.pool.query(text, values)).rows;
    const ann = await person();
    const open = async (page, path) => {
      await page.goto(base + path);
      await page.locator("main h1").first().waitFor();
    };
    const stat = async (label) => ann.locator("dl > div").filter({ hasText: label }).locator("dd").innerText();
    const card = (title) => ann.locator("section").filter({ has: ann.getByRole("heading", { name: title, exact: true }) });
    const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
    await ann.getByRole("link", { name: "Today", exact: true }).click();
    await ann.getByText("You are up to date").waitFor();
    await ann.getByText("Nothing recorded yet.").waitFor();
    step("a new person finds an empty Today page");

    // One job from discovered to sent, by hand.
    await ann.goto(`${base}/app/jobs/new?by=hand`);
    await ann.getByLabel("Job title").fill("ML Engineer");
    await ann.getByRole("button", { name: "Save job" }).click();
    await ann.waitForURL(/jobs\/[0-9a-f-]{36}/);
    const jobUrl = ann.url().split("?")[0];
    await open(ann, "/app/today");
    await card("New jobs to review").getByText("Review ML Engineer").waitFor();
    await ann.getByRole("button", { name: "Review ML Engineer: qualified" }).click();
    await card("Jobs to approve").getByText("Decide on ML Engineer").waitFor();
    await ann.getByRole("button", { name: "Decide on ML Engineer: approved" }).click();
    await card("Applications to send").getByText("Apply to ML Engineer").waitFor();
    await ann.goto(jobUrl);
    assert.equal(await ann.getByLabel("Stage", { exact: true }).inputValue(), "approved");
    await ann.getByLabel("Stage", { exact: true }).selectOption("analyzing");
    for (let i = 0; (await sql("select stage from public.jobs"))[0].stage !== "analyzing"; i++) {
      assert(i < 50, "the stage is saved within 5 seconds");
      await new Promise((r) => setTimeout(r, 100));
    }
    await open(ann, "/app/jobs?stage=analyzing");
    await ann.getByRole("link", { name: /ML Engineer/ }).waitFor();
    await open(ann, "/app/jobs?stage=approved");
    await ann.getByText("No approved jobs").waitFor();
    await ann.goto(jobUrl);
    const form = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Add submission" }) });
    await form.getByLabel("Status").selectOption("submitted");
    await form.getByRole("button", { name: "Add submission" }).click();
    await ann.getByText("Submissions (1)").waitFor();
    await ann.getByLabel("Stage", { exact: true }).waitFor({ state: "detached" });
    await open(ann, "/app");
    assert.equal(await stat("Sent → interview → offer"), "Interviews: Not enough data\n1 waiting, not counted\nOffers: Not enough data");
    await open(ann, "/app/today");
    await ann.getByText("You are up to date").waitFor();
    assert.deepEqual(await card("Done today").getByRole("listitem").allInnerTexts(), ["1 application sent", "1 job added", "3 stages changed"]);
    step("a job goes from discovered to sent, and Today follows it");

    // Known records with known dates.
    const [{ ws, uid }] = await sql("select id as ws, created_by as uid from public.workspaces where type = 'personal'");
    await sql("delete from public.job_events");
    await sql("update public.submissions set submitted_at = now() - interval '8 days'");
    const add = async (title, stage, status, daysAgo) => {
      const [{ id }] = await sql("insert into public.jobs (workspace_id, user_id, title, stage) values ($1, $2, $3, $4) returning id", [ws, uid, title, stage]);
      if (!status) return id;
      const [sub] = await sql(
        "insert into public.submissions (workspace_id, user_id, job_id, status, submitted_at) values ($1, $2, $3, 'submitted', now() - make_interval(days => $4)) returning id",
        [ws, uid, id, daysAgo],
      );
      for (const s of status) await sql("update public.submissions set status = $2 where id = $1", [sub.id, s]);
      return id;
    };
    await add("Rejected after interview", "approved", ["interviewing", "rejected"], 20);
    await add("In interviews", "approved", ["screening", "interviewing"], 10);
    await add("Fresh one", "approved", [], 1);
    await add("Decide me", "qualified");
    await add("Apply me", "approved");
    await add("Look at me", "discovered");
    await add("Not for me", "skipped");
    await sql("insert into public.tasks (workspace_id, user_id, title, due_at) values ($1, $2, 'Late task', now() - interval '3 days'), ($1, $2, 'Next week', now() + interval '7 days')", [ws, uid]);
    const [contact] = await sql("insert into public.contacts (workspace_id, user_id, full_name) values ($1, $2, 'Rita'), ($1, $2, 'Quinn') returning id", [ws, uid]);
    await sql("insert into public.activities (workspace_id, user_id, kind, contact_id, summary, external_id) values ($1, $2, 'email', $3, 'Email from Rita: Your interview', 'gmail:1')", [ws, uid, contact.id]);
    // Quinn wrote and was called back, so nothing is left to do.
    await sql("insert into public.activities (workspace_id, user_id, kind, contact_id, summary, external_id, occurred_at) select $1, $2, 'email', id, 'Email from Quinn: Hi', 'gmail:2', now() - interval '2 minutes' from public.contacts where full_name = 'Quinn'", [ws, uid]);
    await sql("insert into public.activities (workspace_id, user_id, kind, contact_id, summary) select $1, $2, 'call', id, 'Called back' from public.contacts where full_name = 'Quinn'", [ws, uid]);

    await open(ann, "/app");
    const expected = { "Jobs discovered": "8", Qualified: "6", "Applications sent": "4", "Waiting for you": "2", Replies: "2", Interviewing: "1", "Follow-ups due": "2", "Sent → interview → offer": "Interviews: 100%\n2 waiting, not counted\nOffers: 0%\n1 waiting, not counted" };
    for (const [label, value] of Object.entries(expected)) assert.equal(await stat(label), value, label);
    const weeks = await ann.locator("tbody tr").evaluateAll((rows) => rows.map((r) => [...r.querySelectorAll("td")].map((c) => Number(c.innerText))));
    assert.equal(weeks.length, 8);
    assert.deepEqual([weeks.reduce((s, w) => s + w[0], 0), weeks.at(-1)[1]], [4, 2], "4 sent in 8 weeks, 2 interviews this week");
    await shot(ann, "job-search-dashboard");
    step("the dashboard counts a known set of records exactly, and a rejected interview still counts");

    await open(ann, "/app/today");
    const titles = () => ann.locator("main section li a").allInnerTexts();
    const everything = ["Reply to Rita", "Prepare: In interviews", "Late task", "Follow up: ML Engineer", "Decide on Decide me", "Apply to Apply me", "Review Look at me"];
    assert.deepEqual(await titles(), everything);
    await ann.getByText("7 things to do, about 60 minutes").waitFor();
    assert.equal(await ann.getByText("Overdue", { exact: true }).count(), 2);
    await shot(ann, "job-search-today");

    await ann.getByRole("link", { name: "Set your time per day" }).click();
    await ann.getByLabel("Minutes per day").fill("3");
    await ann.getByRole("button", { name: "Save your day" }).click();
    await ann.getByText("Enter a number from 5 to 960").waitFor();
    await ann.getByLabel("Minutes per day").fill("35");
    await ann.getByRole("button", { name: "Save your day" }).click();
    await ann.getByText("Saved.").waitFor();
    await open(ann, "/app/today");
    await ann.getByText("5 things to do, about 35 minutes of your 35").waitFor();
    await ann.getByText("If you have more time (2)").click();
    await ann.getByText("Apply to Apply me").waitFor();
    await shot(ann, "job-search-today-budget");
    step("Today lists the right work in order and fits it into the time per day");

    await ann.getByRole("button", { name: "Late task: Done" }).click();
    await ann.getByText("Late task", { exact: true }).waitFor({ state: "detached" });
    await ann.getByRole("button", { name: /Follow up: ML Engineer: Done/ }).click();
    await ann.getByText("Follow up: ML Engineer", { exact: true }).waitFor({ state: "detached" });
    const [{ days }] = await sql("select follow_up_on - current_date as days from public.submissions where follow_up_on is not null");
    assert(Math.abs(days - 7) <= 1, "asks again in about 7 days");
    await card("Done today").getByText("1 task completed").waitFor();
    step("finished work leaves the list");

    // By keyboard, and on a phone.
    await ann.getByRole("button", { name: "Decide on Decide me: skipped" }).focus();
    await ann.keyboard.press("Enter");
    await ann.getByText("Decide on Decide me").waitFor({ state: "detached" });
    await ann.setViewportSize({ width: 375, height: 800 });
    for (const [path, name] of [["/app", "dashboard"], ["/app/today", "today"], ["/app/jobs", "jobs"], ["/app/settings", "settings"]]) {
      await open(ann, path);
      assert(await overflow(ann) <= 0, `${path} does not scroll sideways on a phone`);
      await shot(ann, `job-search-phone-${name}`);
    }
    step("it works by keyboard and fits a phone");

    const bob = await person();
    await bob.goto(`${base}/signup`);
    await signUp(bob, "Bob");
    await bob.getByRole("heading", { name: /^Welcome/ }).waitFor();
    await open(bob, "/app/today");
    await bob.getByText("You are up to date").waitFor();
    await bob.getByText("Set your time per day").waitFor();
    assert.equal(await bob.getByText(/ML Engineer|Rita|Apply me/).count(), 0);
    step("another person sees none of it");
  },
  { companies: false, jobSearch: true },
);
