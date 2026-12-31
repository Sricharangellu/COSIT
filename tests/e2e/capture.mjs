// Adding a job from a link or a text: reading saves nothing, everything read can be changed, and similar jobs are pointed out.
// The job search is switched off, as at launch. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --import ${new URL("fake-postings.mjs", import.meta.url)}`;

const JOB = "https://jobs.example.org/1";
const NOT_ALLOWED = "This site does not let COSIT read the posting. Open it, copy the text and paste it here.";
const NOT_OPENED = "We couldn't open this link. Try again, or paste the text.";

await runInBrowser(
  "Capture test",
  async ({ api, base, person, shot, signUp, step }) => {
    const sql = async (text, values) => (await api.pool.query(text, values)).rows;
    const ann = await person();
    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
    const [{ ws, uid }] = await sql("select id as ws, created_by as uid from public.workspaces");
    const saved = async () => (await sql("select (select count(*) from public.jobs)::int + (select count(*) from public.companies)::int as n"))[0].n;

    const link = ann.getByLabel("Link to the posting");
    const text = ann.getByLabel("Paste the text of the posting");
    const field = (label) => ann.getByLabel(label, { exact: true });
    const button = (name) => ann.getByRole("button", { name, exact: true });
    const alert = (words) => ann.getByRole("alert").filter({ hasText: words }).waitFor();
    const focused = (locator) => locator.evaluate((el) => el === document.activeElement);
    const start = async () => {
      await ann.goto(`${base}/app/jobs/new`);
      await ann.locator("button:enabled", { hasText: "Read the posting" }).waitFor(); // Enter does nothing before the scripts are there
    };
    const readLink = async (address) => {
      await start();
      await link.fill(address);
      await button("Read the posting").click();
    };
    const onJob = () => ann.waitForURL(/jobs\/[0-9a-f-]{36}/);
    const question = ann.getByRole("group", { name: "You may already have this job" });

    await start();
    await button("Read the posting").click();
    await alert("Add a link or paste the text.");
    assert(await focused(link));
    await link.fill("jobs.example.org/1");
    await ann.keyboard.press("Enter");
    await alert("Enter a full link that starts with https://");
    assert(await focused(link), "the link is what to correct");
    assert.equal((await sql("select count(*)::int as n from public.link_reads"))[0].n, 0, "nothing was opened");
    step("without a link or a text, or with half an address, the form says what to do");

    for (const [address, message] of [
      ["https://www.linkedin.com/jobs/view/1", NOT_ALLOWED],
      ["https://login.example.org/1", NOT_ALLOWED],
      ["https://inside.example.org/1", NOT_OPENED],
      ["https://mixed.example.org/1", NOT_OPENED],
      ["https://nowhere.example.org/1", NOT_OPENED],
      ["https://127.0.0.1/1", NOT_OPENED],
      ["https://jobs.example.org/none", "We found no job on that page. Paste the text, or fill in the form yourself."],
    ]) {
      await readLink(address);
      await alert(message);
      assert.equal(await link.inputValue(), address, "the link stays");
      assert(await focused(text), `${address} leads to the text field`);
    }
    await shot(ann, "capture-1-refused");
    await text.fill("Requirements\nPython");
    await button("Read the posting").click();
    await ann.getByText("Nothing is saved yet. Check what we read, then save.").waitFor();
    assert.equal(await field("Job posting link").inputValue(), "https://jobs.example.org/none", "the link is kept with the text");
    assert.equal(await field("Required skills").inputValue(), "Python");
    assert.equal(await field("Job title").inputValue(), "", "no title is guessed");
    assert.equal(await saved(), 0);
    step("a link that cannot be read is kept, and the text leads on");

    await readLink("https://slow.example.org/1");
    await ann.getByRole("status").filter({ hasText: "Reading the posting. This can take up to 10 seconds." }).waitFor();
    await button("Cancel").click();
    assert(await focused(link));
    await ann.waitForTimeout(3500);
    assert.equal(await link.inputValue(), "https://slow.example.org/1");
    assert.equal(await ann.getByText("Check the job").count(), 0, "an answer after Cancel changes nothing");
    step("reading can be cancelled");

    // By keyboard alone.
    await start();
    await link.focus();
    await ann.keyboard.type(`${JOB}?utm_source=mail`);
    await ann.keyboard.press("Enter");
    await ann.getByText("Found: title, company, reference ID, location, type, required skills, years of experience, description. Not found: work mode, pay, preferred skills, date posted.").waitFor();
    assert(await focused(ann.getByText("Check the job", { exact: true })), "the focus goes to the form");
    await ann.keyboard.press("Tab");
    assert(await focused(field("Job title")));
    for (const [label, value] of [["Job title", "Senior Data Engineer"], ["Company", "Acme Analytics"], ["Reference ID", "JR-1042"], ["Location", "Austin, TX"], ["Employment type", "full_time"], ["Required skills", "Airflow, Python"], ["Years of experience", "5"], ["Pay in words", ""], ["Work mode", ""]])
      assert.equal(await field(label).inputValue(), value, label);
    assert.match(await field("Description").inputValue(), /<img src=x onerror/, "a page is text, never code");
    assert.equal(await ann.evaluate(() => window.hacked), undefined);
    const hints = async () => ann.getByText("From the posting", { exact: true }).count();
    const before = await hints();
    await shot(ann, "capture-2-review");
    await field("Location").fill("");
    await field("Required skills").fill("Python");
    await field("Years of experience").fill("");
    assert.equal(await hints(), before - 3, "a changed value is no longer from the posting");
    assert.equal(await saved(), 0, "reading adds no job and no company");
    await button("Save job").dblclick();
    await onJob();
    const [first] = await sql("select title, location, skills, preferred_skills, min_years, reference_id, employment_type, work_mode, source_url, (select name from public.companies where id = end_client_id) as company from public.jobs");
    assert.deepEqual(first, {
      title: "Senior Data Engineer", location: null, skills: ["Python"], preferred_skills: [], min_years: null, reference_id: "JR-1042", employment_type: "full_time", work_mode: null,
      source_url: `${JOB}?utm_source=mail`, company: "Acme Analytics",
    });
    assert.equal(await saved(), 2, "one job and one company, also after a double click");
    await field("Vendor").waitFor(); // open, for the first submission
    step("what was read is shown first, and saved as the person left it");

    const [{ id: jobId }] = await sql("select id from public.jobs");
    const [{ id: vendor }] = await sql("insert into public.companies (workspace_id, user_id, name, kind) values ($1, $2, 'Vendor A', 'vendor') returning id", [ws, uid]);
    await sql("insert into public.submissions (workspace_id, user_id, job_id, vendor_id, status) values ($1, $2, $3, $4, 'interviewing')", [ws, uid, jobId, vendor]);
    await readLink(`${JOB}?utm_source=other`);
    await field("Location").fill("Dallas, TX");
    await button("Save job").click();
    await question.waitFor();
    assert(await focused(question.getByRole("heading")), "the question gets the focus");
    for (const words of ["Very likely the same job", "Senior Data Engineer · Acme Analytics · Open", /Matches: same link, same reference ID \(JR-1042\), same company, same title/, /^Submissions: Vendor A: Interview\b(?!ing)/]) await question.getByText(words).first().waitFor();
    assert.equal(await question.getByRole("link", { name: /^Open this job/ }).getAttribute("target"), "_blank");
    assert.equal(await question.getByRole("button", { name: /add the link/ }).count(), 0, "it has this link already");
    await shot(ann, "capture-3-similar");
    await ann.setViewportSize({ width: 320, height: 700 });
    assert(await ann.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "the question fits a phone");
    await shot(ann, "capture-3-similar-phone");
    await ann.setViewportSize({ width: 1200, height: 900 });
    await question.getByRole("button", { name: "Cancel" }).click();
    assert(await focused(field("Job title")));
    assert.equal(await question.count(), 0);
    assert.equal(await field("Location").inputValue(), "Dallas, TX", "what was typed stays");
    // Enter in a field must never answer the question.
    await button("Save job").click();
    await question.waitFor();
    await field("Job title").focus();
    await ann.keyboard.press("Enter");
    await question.waitFor();
    await ann.waitForTimeout(500);
    assert.equal((await sql("select count(*)::int as n from public.jobs"))[0].n, 1);
    await question.getByRole("button", { name: "Save as a new job" }).click();
    await onJob();
    assert.equal((await sql("select count(*)::int as n from public.jobs"))[0].n, 2);
    step("a similar job is named with its reasons, status and submissions, and never blocks");

    // Editing, with the check failing first.
    const [{ id: other }] = await sql("insert into public.jobs (workspace_id, user_id, title) values ($1, $2, 'Cook') returning id", [ws, uid]);
    await ann.goto(`${base}/app/jobs/${other}`);
    await ann.getByText("Edit job details").click();
    await field("Reference ID").fill("jr1042");
    api.refuse((call) => call.startsWith("POST /rest/v1/rpc/match_jobs"));
    await button("Save changes").click();
    await alert(/We couldn't check for similar jobs\. Nothing was saved\. Try again\. Reference: [0-9a-f]{8}/);
    assert.equal(await field("Reference ID").inputValue(), "jr1042");
    api.refuse(null);
    await button("Save changes").click();
    await question.waitFor();
    assert.deepEqual(await sql("select reference_id from public.jobs where id = $1", [other]), [{ reference_id: null }]);
    await question.getByRole("button", { name: "Save anyway" }).click();
    await ann.getByText("Saved.").waitFor();
    assert.deepEqual(await sql("select reference_id from public.jobs where id = $1", [other]), [{ reference_id: "jr1042" }]);
    step("an edit asks too, and a check that fails saves nothing");

    await sql("insert into public.companies (workspace_id, user_id, name, kind, archived_at) values ($1, $2, 'Old Co', 'client', now())", [ws, uid]);
    await start();
    await ann.getByRole("link", { name: "Fill in the form yourself" }).click();
    assert.deepEqual(await ann.locator("#known-companies option").evaluateAll((all) => all.map((o) => o.value)), ["Acme Analytics"], "an archived company is not offered");
    await ann.getByText("Nothing is saved yet. Only the title is required.").waitFor();
    await button("Start over").click();
    await ann.getByText("Start over? What you see here is lost.").waitFor();
    assert(await focused(button("Cancel")));
    await button("Start over").click();
    await ann.getByLabel("Link to the posting").waitFor();
    await ann.getByRole("link", { name: "Fill in the form yourself" }).click();
    await field("Job title").fill("Baker");
    api.refuse((call) => call.startsWith("POST /rest/v1/jobs"));
    await button("Save job").click();
    await alert(/Something went wrong saving that\. Please try again\. Reference:/);
    assert.equal(await field("Job title").inputValue(), "Baker");
    api.refuse(null);
    await button("Save job").click();
    await onJob();
    step("a title alone is enough, and a failed save keeps it");

    // The database that counts cannot be asked, and then the limit.
    api.refuse((call) => call.startsWith("POST /rest/v1/rpc/take_link_read"));
    await readLink(JOB);
    await alert(NOT_OPENED);
    api.refuse(null);
    await sql("insert into public.link_reads (user_id) select $1 from generate_series(1, 20)", [uid]);
    await readLink(JOB);
    await alert("You have read many links in a short time. Try again in an hour, or paste the text.");
    step("no link is read when the limit is reached or cannot be checked");

    await ann.setViewportSize({ width: 320, height: 700 });
    for (const path of ["/app/jobs/new", "/app/jobs/new?by=hand"]) {
      await ann.goto(base + path);
      await ann.locator("main h1").waitFor();
      assert(await ann.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${path} does not scroll sideways`);
      await shot(ann, `capture-phone${path.includes("?") ? "-form" : ""}`);
    }
    step("both steps fit a phone");
  },
  { companies: false },
);
