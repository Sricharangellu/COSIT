// "Was I already submitted?": the answer for a client and for a reference ID, an honest "no", a failed check, and the note on the page of a job.
// How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("Already submitted test", async ({ api, base, create, person, shot, signUp, step }) => {
  const { pool } = api;
  const [ann, bob] = [await person({ timezoneId: "America/Chicago" }), await person()];
  for (const [page, name] of [[ann, "Ann"], [bob, "Bob"]]) {
    await page.goto(`${base}/signup`);
    await signUp(page, name);
    await page.getByRole("heading", { name: /^Welcome/ }).waitFor();
  }
  await ann.goto(`${base}/onboarding`);
  await create(ann, "My company", "Acme Org");
  const adder = async (email, type) => {
    const { rows: [where] } = await pool.query("select w.id as workspace_id, u.id as user_id from public.workspaces w join auth.users u on u.id = w.created_by where u.email = $1 and w.type = $2", [email, type]);
    return async (table, values) => {
      const row = { ...where, ...values };
      const keys = Object.keys(row);
      return (await pool.query(`insert into public.${table} (${keys}) values (${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row))).rows[0].id;
    };
  };
  const add = await adder("ann@test.invalid", "personal");
  const vendorA = await add("companies", { name: "Vendor A", kind: "vendor" });
  const vendorB = await add("companies", { name: "Vendor B", kind: "vendor" });
  const rita = await add("contacts", { full_name: "Rita Example", company_id: vendorA });
  const labs = await add("companies", { name: "Example Labs, Inc.", kind: "client" });
  const twin = await add("companies", { name: "example labs", kind: "client" });
  const jobs = {};
  for (const [key, title, client, reference_id] of [["data", "Data Engineer", labs, "REQ-7781"], ["bi", "BI Developer", twin, null], ["next", "Platform Engineer", labs, "REQ-9000"], ["hidden", "Hidden Client Job", null, "HX-500"]])
    jobs[key] = await add("jobs", { title, end_client_id: client, reference_id });
  const first = await add("submissions", { job_id: jobs.data, vendor_id: vendorA, recruiter_id: rita, status: "rejected", submitted_at: "2026-01-03T03:00:00Z", rate: 72 });
  await add("submissions", { job_id: jobs.bi, vendor_id: vendorB, status: "prospect", rtr: "signed" });
  await add("submissions", { job_id: jobs.hidden, vendor_id: vendorB, status: "submitted", submitted_at: "2026-01-04T18:00:00Z" });
  // The same words where Ann must not find them.
  for (const [email, type] of [["bob@test.invalid", "personal"], ["ann@test.invalid", "organization"]]) {
    const other = await adder(email, type);
    const client = await other("companies", { name: "Example Labs", kind: "client" });
    const job = await other("jobs", { title: "Secret job", end_client_id: client, reference_id: "REQ-7781" });
    if (type === "personal") await other("submissions", { job_id: job, status: "submitted", submitted_at: new Date() });
  }

  const main = ann.locator("main");
  const verdict = (text) => main.getByRole("status").getByRole("heading", { level: 2, name: text }).waitFor();
  const field = ann.getByRole("searchbox", { name: "Client name or reference ID" });
  const ask = async (words) => {
    await field.fill(words);
    await field.press("Enter");
  };

  await ann.goto(`${base}/app/submissions`);
  await main.getByRole("link", { name: "Was I already submitted?" }).click();
  await main.getByRole("heading", { level: 1, name: "Was I already submitted?" }).waitFor();
  assert.equal(await ann.title().then((t) => t.startsWith("Was I already submitted?")), true);
  await ask("example labs llc");
  await verdict("Yes. 1 submission was sent to example labs / Example Labs, Inc.");
  const rows = main.locator("li a");
  assert.equal(await rows.count(), 2);
  assert.match((await rows.first().innerText()).replace(/\s+/g, " "), /^Vendor A · Recruiter Rita Example · \$72\.00\/hr · Submitted Jan 2, 2026 Data Engineer · Reference REQ-7781 · Example Labs, Inc\. · Rejected$/, "the day is the one in the person's zone");
  assert.match(await rows.last().innerText(), /Vendor B · No rate recorded · Not sent yet, added [\s\S]* · RTR signed/);
  assert.equal(await main.getByText("Secret job").count(), 0);
  await shot(ann, "submitted-1-yes");
  await rows.first().click();
  await ann.waitForURL((url) => url.pathname === `/app/submissions/${first}`);
  await ann.goBack();
  step("a client, written differently and saved twice: who, when and at what rate, for all its jobs, and nothing of anybody else");

  await ask("req 7781");
  await verdict('Yes. 1 submission was sent for the reference ID "req 7781".');
  await main.getByRole("heading", { name: "Other jobs of the same client" }).waitFor();
  await ask("REQ-9000");
  await verdict('No submission for "REQ-9000" is recorded in COSIT.');
  await main.getByText("1 sent submission has no client recorded, so it could be for this client.").waitFor();
  await main.getByText("Show it").click();
  await main.getByText("Hidden Client Job").waitFor();
  await main.getByText(/A vendor may also have sent you/).waitFor();
  await shot(ann, "submitted-2-no");
  await ask("Example");
  await verdict("Maybe. 1 submission was sent to");
  await ask("x");
  await main.getByText("Type at least 2 characters.").waitFor();
  assert.equal(new URL(ann.url()).searchParams.get("ask"), "submitted", "it goes on asking the same question");
  step("a reference ID, a no that says what is not known, and a similar name");

  api.refuse((call) => call.includes("/rest/v1/submission_list"));
  await ask("Example Labs");
  const alert = main.getByRole("alert");
  await alert.filter({ hasText: 'We couldn\'t check whether you were already submitted. This is not a "no".' }).waitFor();
  assert.equal(await main.getByText(/No submission|Not sent/).count(), 0);
  await ann.goto(`${base}/app/search?q=REQ-7781`);
  await alert.waitFor();
  await main.getByRole("heading", { name: "Jobs (1)" }).waitFor();
  await ann.goto(`${base}/app/jobs/${jobs.next}`);
  await alert.filter({ hasText: "We couldn't load what was sent to this client before." }).waitFor();
  await main.getByRole("heading", { level: 1, name: "Platform Engineer" }).waitFor();
  api.refuse(null);
  await alert.getByRole("button", { name: "Try again" }).click();
  await main.getByRole("heading", { name: "Already sent to Example Labs, Inc. for other jobs (1)" }).waitFor();
  assert.match(await main.locator("li a").filter({ hasText: "Vendor A" }).innerText(), /Submitted Jan 2, 2026/);
  await shot(ann, "submitted-3-job");
  await ann.goto(`${base}/app/jobs/${jobs.bi}`);
  await main.locator("li a").filter({ hasText: "Example Labs, Inc." }).waitFor(); // saved under another name than this job's client
  for (const job of [jobs.data, jobs.hidden]) {
    await ann.goto(`${base}/app/jobs/${job}`);
    await ann.waitForLoadState("networkidle");
    assert.equal(await main.getByText("Already sent to").count(), 0, "nothing sent for another job, or no client");
  }
  await ann.goto(`${base}/app/jobs/${jobs.bi}`);
  await main.getByRole("heading", { name: "Already sent to example labs for other jobs (1)" }).waitFor();
  step("a check that failed never looks like a no, and the rest of the page still works. The page of a job names what went to its client");

  await ann.goto(`${base}/app/search?q=REQ7781`);
  await verdict('Yes. 1 submission was sent for the reference ID "REQ7781".');
  await ann.waitForLoadState("networkidle");
  assert.equal(await main.getByText("Nothing matches").count(), 0);
  await ann.goto(`${base}/app/search?q=Rita`);
  await main.getByRole("heading", { name: "Recruiters and contacts (1)" }).waitFor();
  assert.equal(await main.getByText(/No submission for/).count(), 0, "an ordinary search does not say no");
  await main.getByRole("link", { name: 'Was I already submitted to "Rita"?' }).click();
  await verdict('No submission for "Rita" is recorded in COSIT.');
  await main.getByRole("link", { name: 'Search everything for "Rita" instead' }).click();
  await ann.waitForURL(`${base}/app/search?q=Rita`);
  step("an ordinary search answers a whole name or reference ID, and otherwise leads to the question with the words kept");

  const plain = await person({ javaScriptEnabled: false, storageState: await ann.context().storageState(), viewport: { width: 320, height: 640 } });
  await plain.goto(`${base}/app/search?ask=submitted`);
  await plain.getByRole("searchbox").fill("example labs");
  await plain.keyboard.press("Enter");
  await plain.waitForURL(`${base}/app/search?ask=submitted&q=example+labs`);
  await plain.getByText("Yes. 1 submission was sent to").waitFor();
  await ann.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/app/search?ask=submitted&q=example+labs", "/app/search?ask=submitted&q=nobody", `/app/search?ask=submitted&q=${"w".repeat(100)}`, `/app/jobs/${jobs.next}`]) {
    await ann.goto(base + path);
    await ann.waitForLoadState("networkidle");
    assert.equal(await ann.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${path} scrolls sideways at 320 px`);
    for (const a of await main.locator("li a").all()) assert((await a.boundingBox()).height >= 44, path);
  }
  await ann.goto(`${base}/app/search?ask=submitted&q=example+labs`);
  await verdict("Yes. 1 submission was sent to");
  await shot(ann, "submitted-4-phone");
  step("without scripts, and on a phone of 320 px");
});
