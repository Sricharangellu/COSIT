// What job seekers get at launch: the whole job search, and no sign of the company side. How to run: see harness.mjs.
// The job search is in the database but switched off, as after the next release.
import assert from "node:assert/strict";
import { moveTo, runInBrowser } from "./harness.mjs";

const expectSoon = async (check) => {
  for (let i = 0; i < 50; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail("did not happen in 5 seconds");
};

await runInBrowser(
  "Launch test",
  async ({ api, base, mayViolate, person, shot, signUp, step }) => {
    // Pages show a placeholder first. Wait for the real content before checking that something is absent.
    const open = async (page, path) => {
      await page.goto(base + path);
      await page.locator("main h1").first().waitFor();
    };
    const ann = await person({ timezoneId: "America/Chicago" }); // the app itself runs in UTC
    for (const path of ["/", "/privacy", "/terms"]) {
      await ann.goto(base + path);
      await ann.locator('a[href="mailto:support@test.invalid"]').waitFor();
    }
    step("the landing page, privacy page and terms show the support address");

    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
    await ann.goto(`${base}/app/companies`);
    const company = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Save company" }) });
    await company.getByLabel("Name", { exact: true }).fill("Vendor A");
    await ann.getByRole("button", { name: "Save company" }).click();
    await ann.waitForURL(/companies\/[0-9a-f-]{36}/);
    await ann.goto(`${base}/app/contacts`);
    const contact = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Save contact" }) });
    await contact.getByLabel("Name", { exact: true }).fill("Rita");
    await contact.getByLabel("Company", { exact: true }).selectOption({ label: "Vendor A" });
    await ann.getByRole("button", { name: "Save contact" }).click();
    await ann.waitForURL(/contacts\/[0-9a-f-]{36}/);
    await ann.goto(`${base}/app/jobs/new?by=hand`);
    await ann.getByLabel("Job title").fill("BI Developer");
    await ann.getByRole("button", { name: "Save job" }).click();
    await ann.waitForURL(/jobs\/[0-9a-f-]{36}/);
    const form = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Add submission" }) });
    await form.getByLabel("Vendor", { exact: true }).selectOption({ label: "Vendor A" });
    await form.getByRole("button", { name: "Add submission" }).click();
    await ann.getByText("Submissions (1)").waitFor();
    assert.equal(await ann.getByText(/· Reference|^Skills:/).count(), 0);
    await api.pool.query("update public.jobs set reference_id = 'JR-1042', salary_min = 60, salary_max = 70, salary_unit = 'hourly', skills = '{SQL,Power BI}'");
    await ann.reload();
    for (const text of [/Reference JR-1042/, /\$60\.00\/hr to \$70\.00\/hr/, /Skills: SQL, Power BI\./]) await ann.locator("main").getByText(text).first().waitFor();
    await ann.goto(`${base}/app/pipeline`);
    await ann.getByText("BI Developer").first().waitFor();
    await ann.goto(`${base}/app/tasks`);
    await ann.getByLabel("New follow-up").fill("Call Rita");
    await ann.getByRole("button", { name: "Add", exact: true }).click();
    await ann.getByText("Call Rita").waitFor();
    step("sign up, company, contact, job, submission, pipeline and task work");

    // Evenings, when it is already the next day in UTC. Chicago is 6 hours behind UTC in winter and 5 in summer.
    await ann.getByLabel("New follow-up").fill("Evening call");
    await ann.getByLabel("Due", { exact: true }).fill("2020-01-02T21:30");
    await ann.getByRole("button", { name: "Add", exact: true }).click();
    await ann.getByText("Due Jan 2, 2020, 9:30 PM").waitFor();
    assert.equal((await api.pool.query("select due_at from public.tasks where title = 'Evening call'")).rows[0].due_at.toISOString(), "2020-01-03T03:30:00.000Z");
    await open(ann, "/app/contacts");
    await ann.getByRole("link", { name: "Rita" }).first().click();
    await ann.getByLabel("When").fill("2020-07-02T21:30");
    await ann.getByLabel("What happened").fill("Talked about the rate");
    await ann.getByRole("button", { name: "Log it" }).click();
    await ann.getByText("Jul 2, 2020, 9:30 PM").first().waitFor();
    assert.equal((await api.pool.query("select occurred_at from public.activities where summary = 'Talked about the rate'")).rows[0].occurred_at.toISOString(), "2020-07-03T02:30:00.000Z");
    step("a task and a call keep the time that was typed, in the visitor's time zone");

    const cookie = async () => (await ann.context().cookies()).find((c) => c.name === "sb-localhost-auth-token");
    const holdSession = async (session) => ann.context().addCookies([{ ...(await cookie()), value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}` }]);
    const expire = async () => holdSession(await api.expiredSession("ann@test.invalid"));
    const held = async () => JSON.parse(Buffer.from((await cookie()).value.replace("base64-", ""), "base64url").toString());
    const renewals = async (count) => {
      assert.equal(api.renewed.length, count, "times the session was renewed");
      assert.ok((await held()).expires_at > Date.now() / 1000, "the browser holds the renewed session");
    };
    // Next.js loads linked pages in the background, four at a time. One that starts just after the session is over renews it too,
    // so on a slow computer the count would differ. Only what the person does counts here.
    const noBackground = (route) => (route.request().headers()["next-router-prefetch"] ? route.abort() : route.continue());
    await ann.route("**/*", noBackground);
    await expire();
    await open(ann, "/app/tasks");
    await renewals(1);
    await expire();
    await ann.getByLabel("New follow-up").fill("Typed for over an hour");
    await ann.getByRole("button", { name: "Add", exact: true }).click();
    await ann.getByText("Typed for over an hour").waitFor();
    await renewals(2);
    await expire();
    await open(ann, "/login");
    assert.equal(ann.url(), `${base}/app`, "still signed in");
    await renewals(3); // the renewed session came along with the redirect
    const good = await held();
    await holdSession({ ...(await api.expiredSession("ann@test.invalid")), refresh_token: "unknown" });
    await ann.goto(`${base}/app/tasks`);
    await ann.waitForURL(`${base}/login`);
    assert.equal(await cookie(), undefined, "the useless session is gone");
    await ann.context().addCookies([{ name: "sb-localhost-auth-token", url: base, value: `base64-${Buffer.from(JSON.stringify(good)).toString("base64url")}` }]);
    await ann.unroute("**/*", noBackground);
    step("a session that is over is renewed: opening a page, saving a form and through a redirect. Without a renewal, people log in again");

    await open(ann, "/app/jobs");
    await ann.getByRole("link", { name: "BI Developer" }).first().click();
    await ann.getByRole("button", { name: "Delete job" }).waitFor();
    const jobPath = new URL(ann.url()).pathname.replace("/app", "");
    // Two tabs opened before it is sent. They still offer to delete it.
    const oldTabs = [];
    const [{ id: onlyOne }] = (await api.pool.query("select id from public.submissions")).rows;
    const submissionPath = `/app/submissions/${onlyOne}`;
    for (const [first, confirm, refusal] of [
      ["Remove submission", "Remove this submission?", "A submission that was sent cannot be deleted. Withdraw it instead."],
      ["Delete job", "Delete this job and all its submissions?", "This job has a submission that was sent, so it stays on record."],
    ]) {
      const tab = await ann.context().newPage();
      await open(tab, first === "Remove submission" ? submissionPath : `/app${jobPath}`);
      if (first === "Remove submission") await tab.getByText("Edit submission").click();
      await tab.getByRole("button", { name: first }).click();
      oldTabs.push([tab.locator("form").filter({ hasText: confirm }), refusal]);
    }
    const main = ann.locator("main");
    const submission = async () => (await api.pool.query("select status, next_step, submitted_at from public.submissions")).rows[0];
    await moveTo(main, "withdrawn", { asks: true });
    await ann.getByText("Withdrawn", { exact: true }).first().waitFor();
    await expectSoon(async () => (await submission()).status === "withdrawn");
    assert.equal((await submission()).submitted_at, null, "withdrawing something never sent does not mark it as sent");
    await moveTo(main, "submitted", { asks: true });
    await ann.getByRole("button", { name: "Delete job" }).waitFor({ state: "detached" });
    assert.notEqual((await submission()).submitted_at, null);
    await open(ann, submissionPath);
    await ann.getByText("Edit submission").click();
    await ann.getByText("This was sent, so it stays on record.").waitFor();
    assert.equal(await ann.getByRole("button", { name: "Remove submission" }).count(), 0);
    for (const [form, refusal] of oldTabs) {
      await form.getByRole("button", { name: /^(Remove submission|Delete job)$/ }).click();
      await form.getByRole("alert").filter({ hasText: refusal }).waitFor();
      assert.equal((await submission())?.status, "submitted", "still there");
      await form.page().close();
    }
    step("a submission that was sent cannot be deleted, nor its job, not even from a tab opened before");

    // The edit form is still open while the status changes in the list. Saving it must not bring back the old one.
    await moveTo(main, "interview");
    await expectSoon(async () => (await submission()).status === "interviewing");
    await ann.getByText("Interview", { exact: true }).first().waitFor();
    const editForm = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Save submission" }) });
    await editForm.getByLabel("Next step").fill("Call on Monday");
    await editForm.getByRole("button", { name: "Save submission" }).click();
    await expectSoon(async () => (await submission()).next_step === "Call on Monday");
    assert.equal((await submission()).status, "interviewing", "the open form did not bring back the old status");
    step("saving an open form keeps a status that was changed outside it");

    // Marked as sent by mistake: back to New opportunity clears the date, and then it can be removed.
    const { rows: [mistake] } = await api.pool.query("insert into public.jobs (workspace_id, user_id, title) select workspace_id, user_id, 'Sent by mistake' from public.jobs limit 1 returning id, workspace_id, user_id");
    const { rows: [sentByMistake] } = await api.pool.query("insert into public.submissions (workspace_id, user_id, job_id, status, submitted_at) values ($1, $2, $3, 'submitted', now()) returning id", [mistake.workspace_id, mistake.user_id, mistake.id]);
    const sentDates = async () => (await api.pool.query("select submitted_at from public.submissions where job_id = $1", [mistake.id])).rows.map((s) => s.submitted_at);
    await open(ann, `/app/submissions/${sentByMistake.id}`);
    await ann.getByText("Edit submission").click();
    await ann.getByText("Marked by mistake? Move it back to a status before Submitted first.").waitFor();
    await moveTo(main, "new", { asks: true });
    await ann.getByRole("button", { name: "Remove submission" }).click();
    assert.deepEqual(await sentDates(), [null], "the date it was sent is cleared");
    await ann.locator("form").filter({ hasText: "Remove this submission?" }).getByRole("button", { name: "Remove submission" }).click();
    await expectSoon(async () => (await sentDates()).length === 0);
    await ann.waitForURL(`${base}/app/jobs/${mistake.id}`);
    await ann.getByRole("button", { name: "Delete job" }).click();
    await ann.locator("form").filter({ hasText: "Delete this job" }).getByRole("button", { name: "Delete job" }).click();
    await ann.waitForURL(`${base}/app/jobs`);
    step("a submission marked as sent by mistake can be set back to New opportunity and removed");

    await open(ann, "/app");
    await shot(ann, "launch-dashboard");
    for (const path of ["", "/pipeline", "/jobs", "/companies", "/contacts", "/tasks", "/settings"]) {
      await open(ann, `/app${path}`);
      assert.equal(await ann.locator('a[href^="/w"], a[href="/onboarding"]').count(), 0, `no company links on /app${path}`);
    }
    const { rows } = await api.pool.query("select id from public.workspaces where type = 'personal'");
    const hidden = ["/workspaces", "/onboarding", "/%6Fnboarding", `/w/${rows[0].id}`, `/w/${rows[0].id}/finance`, `/invite/${"a".repeat(64)}`];
    for (const path of hidden) {
      await ann.goto(base + path);
      assert.equal(ann.url(), `${base}/app`, path);
    }
    step("no page links to the company side, and its addresses lead back to the job search");

    for (const path of ["today", "jobs/import", "profile-facts", "resumes", "resumes/file/00000000-0000-4000-8000-000000000000", "export"]) {
      await ann.goto(`${base}/app/${path}`);
      assert.equal(ann.url(), `${base}/app`);
    }
    for (const path of ["", "/jobs", "/jobs/new", "/submissions", "/settings", jobPath, submissionPath.replace("/app", "")]) {
      await open(ann, `/app${path}`);
      // The date filters offer the day "Today". Nothing else may say it.
      const days = await ann.locator('#filter-panel option[value="next:0"]').count();
      assert.equal(await ann.getByText("History", { exact: true }).count(), path === jobPath ? 1 : 0, `only a job has a history, not /app${path}`);
      assert.equal(await ann.getByText(/^(Today|Resumes|Resume used|Stage|Any stage|Your day|What you look for|Import|Match|Jobs discovered|Last 8 weeks|Where you applied|Confirmed on|Confirmation number|No confirmation yet|Your data|Download my data)$/).count(), days, `no sign of the unfinished job search pages on /app${path}`);
    }
    await open(ann, "/privacy");
    assert.equal(await ann.getByText(/resume/i).count(), 0, "the privacy page does not mention resumes yet");
    assert.equal(await ann.getByText(/You can download/).count(), 0);
    await ann.getByText(/Submissions that were sent\s+stay until your account is deleted/).waitFor();
    step("the job search pages that are not released yet stay hidden");
    // Hostile text that got into the HTML of a page must not run, and every page has a code of its own.
    const intruder = await person();
    mayViolate.add(intruder);
    const hostile = '<script>window.hacked = 1</script><script src="data:text/javascript,window.hacked=1"></script><img src="data:," onerror="window.hacked = 1"><a id="bad" href="javascript:void(window.hacked = 1)">x</a>';
    await intruder.route((url) => url.origin === base, async (route) => {
      if (route.request().resourceType() !== "document") return route.continue();
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace("</body>", `${hostile}</body>`) });
    });
    const codes = new Set();
    for (const path of ["/", "/privacy", "/terms", "/login", "/signup", "/forgot-password", "/reset-password", "/does-not-exist"]) {
      const code = /'nonce-([^']+)'/.exec((await intruder.goto(base + path)).headers()["content-security-policy"])[1];
      assert(!codes.has(code), `${path} has its own code`);
      codes.add(code);
      await intruder.evaluate(() => document.getElementById("bad").click());
      await intruder.waitForTimeout(100);
      assert.equal(await intruder.evaluate(() => window.hacked ?? null), null, `nothing injected runs on ${path}`);
    }
    step("injected code does not run on any public page");

    const bob = await person();
    await bob.goto(`${base}/signup`);
    await signUp(bob, "Bob");
    await bob.getByRole("heading", { name: /^Welcome/ }).waitFor();
    for (const path of ["/companies", "/contacts", "/jobs", "/tasks"]) {
      await open(ann, `/app${path}`);
      assert.notEqual(await ann.getByText(/Vendor A|Rita|BI Developer/).count(), 0, `Ann sees hers on ${path}`);
      await open(bob, `/app${path}`);
      assert.equal(await bob.getByText(/Vendor A|Rita|BI Developer/).count(), 0, path);
    }
    step("another person sees none of it");
  },
  { companies: false },
);
