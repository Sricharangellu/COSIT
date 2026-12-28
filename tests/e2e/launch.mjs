// What job seekers get at launch: the whole job search, and no sign of the company side. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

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
    const ann = await person();
    for (const path of ["/", "/privacy", "/terms"]) {
      await ann.goto(base + path);
      await ann.locator('a[href="mailto:support@test.invalid"]').waitFor();
    }
    step("the landing page, privacy page and terms show the support address");

    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
    await ann.goto(`${base}/app/companies`);
    await ann.getByLabel("Name", { exact: true }).fill("Vendor A");
    await ann.getByRole("button", { name: "Save company" }).click();
    await ann.waitForURL(/companies\/[0-9a-f-]{36}/);
    await ann.goto(`${base}/app/contacts`);
    await ann.getByLabel("Name", { exact: true }).fill("Rita");
    await ann.getByLabel("Company", { exact: true }).selectOption({ label: "Vendor A" });
    await ann.getByRole("button", { name: "Save contact" }).click();
    await ann.waitForURL(/contacts\/[0-9a-f-]{36}/);
    await ann.goto(`${base}/app/jobs/new`);
    await ann.getByLabel("Job title").fill("BI Developer");
    await ann.getByRole("button", { name: "Save job" }).click();
    await ann.waitForURL(/jobs\/[0-9a-f-]{36}/);
    const form = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Add submission" }) });
    await form.getByLabel("Vendor").selectOption({ label: "Vendor A" });
    await form.getByRole("button", { name: "Add submission" }).click();
    await ann.getByText("Submissions (1)").waitFor();
    await ann.goto(`${base}/app/pipeline`);
    await ann.getByText("BI Developer").first().waitFor();
    await ann.goto(`${base}/app/tasks`);
    await ann.getByLabel("New follow-up").fill("Call Rita");
    await ann.getByRole("button", { name: "Add", exact: true }).click();
    await ann.getByText("Call Rita").waitFor();
    step("sign up, company, contact, job, submission, pipeline and task work");

    await open(ann, "/app/jobs");
    await ann.getByRole("link", { name: "BI Developer" }).first().click();
    await ann.getByRole("button", { name: "Delete job" }).waitFor();
    const jobPath = new URL(ann.url()).pathname.replace("/app", "");
    const status = ann.getByLabel("Change status");
    const submission = async () => (await api.pool.query("select status, next_step, submitted_at from public.submissions")).rows[0];
    await status.selectOption("withdrawn");
    await ann.getByText("Withdrawn", { exact: true }).first().waitFor();
    await expectSoon(async () => (await submission()).status === "withdrawn");
    assert.equal((await submission()).submitted_at, null, "withdrawing something never sent does not mark it as sent");
    await status.selectOption("submitted");
    await ann.getByRole("button", { name: "Delete job" }).waitFor({ state: "detached" });
    assert.notEqual((await submission()).submitted_at, null);
    await ann.getByText("Edit submission").click();
    await ann.getByText("This was sent, so it stays on record.").waitFor();
    assert.equal(await ann.getByRole("button", { name: "Remove submission" }).count(), 0);
    step("a submission that was sent cannot be deleted, nor its job");

    // The edit form is still open while the status changes in the list. Saving it must not bring back the old one.
    await status.selectOption("interviewing");
    await expectSoon(async () => (await submission()).status === "interviewing");
    await ann.getByText("Interviewing", { exact: true }).first().waitFor();
    await ann.getByLabel("Next step").first().fill("Call on Monday");
    await ann.getByRole("button", { name: "Save submission" }).click();
    await expectSoon(async () => (await submission()).next_step === "Call on Monday");
    assert.equal((await submission()).status, "interviewing", "the open form did not bring back the old status");
    step("saving an open form keeps a status that was changed outside it");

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
    for (const path of ["", "/jobs", "/jobs/new", "/settings", jobPath]) {
      await open(ann, `/app${path}`);
      assert.equal(await ann.getByText(/^(Today|Resumes|Resume used|Stage|Any stage|Your day|What you look for|Import|Match|Pay from \(USD\)|Jobs discovered|Last 8 weeks|History|Date sent|Where you applied|Confirmed on|Confirmation number|No confirmation yet|Your data|Download my data)$/).count(), 0, `no sign of the unfinished job search pages on /app${path}`);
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
