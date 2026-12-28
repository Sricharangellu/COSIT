// From a new candidate to a placement, with every check on the way, and who may see it. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("Recruiting test", async ({ api, base, create, invite, person, shot, signUp, step }) => {
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  const heading = (page, name) => page.getByRole("heading", { name, exact: true }).waitFor();
  const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);

  const ann = await person();
  ann.on("dialog", (d) => d.accept());
  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.waitForURL(/\/app$/);
  await ann.goto(`${base}/onboarding`);
  const acme = await create(ann, "My company", "Acme Staffing");

  await ann.goto(`${acme}/candidates`);
  await ann.getByLabel("Name", { exact: true }).fill("Cara Cole");
  await ann.getByLabel("Email", { exact: true }).fill("cara@x.test");
  await ann.getByLabel("How they work").selectOption("c2c");
  await ann.getByLabel("Current employer").fill("Vendor One");
  await ann.getByLabel("Skills").fill("Java, SQL");
  await ann.getByLabel("Rate they ask for", { exact: true }).fill("72.555");
  await button(ann, "Save candidate").click();
  await ann.getByText("Enter an amount such as 72.50").waitFor();
  assert.equal(await ann.getByLabel("Name", { exact: true }).inputValue(), "Cara Cole", "nothing typed is lost");
  await ann.getByLabel("Rate they ask for", { exact: true }).fill("72.50");
  await button(ann, "Save candidate").click();
  await heading(ann, "Cara Cole");
  const cara = ann.url();
  await ann.getByText("5 of 5 checks open").waitFor();
  await ann.goto(`${acme}/candidates`);
  await ann.locator("summary", { hasText: "Add a candidate" }).click();
  await ann.getByLabel("Name", { exact: true }).fill("Cara C");
  await ann.getByLabel("Email", { exact: true }).fill("CARA@x.test");
  await button(ann, "Save candidate").click();
  await ann.getByText("This person may already be a contact.").waitFor();
  await ann.getByRole("link", { name: "Cara Cole, cara@x.test" }).click();
  await ann.getByRole("link", { name: "Candidate details" }).waitFor();
  step("add a candidate; the same person is recognised");

  await ann.goto(`${acme}/contacts`);
  await ann.locator("summary", { hasText: "Add a contact" }).click();
  await ann.getByLabel("Name", { exact: true }).fill("Dan Diaz");
  await button(ann, "Save contact").click();
  await heading(ann, "Dan Diaz");
  await ann.getByRole("link", { name: "Make candidate" }).click();
  await ann.getByText("Make Dan Diaz a candidate").waitFor();
  await ann.getByLabel("Skills").fill("java");
  await button(ann, "Save candidate").click();
  await heading(ann, "Dan Diaz");
  step("turn an existing contact into a candidate");

  await ann.goto(`${acme}/jobs`);
  await ann.getByLabel("Job title").fill("Java Developer");
  await ann.getByLabel("Client", { exact: true }).fill("Big Bank");
  await ann.getByLabel("Skills").fill("java, sql, aws");
  await button(ann, "Save job").click();
  await heading(ann, "Java Developer");
  const job = ann.url();
  await ann.getByText("2 of 3 skills: java, sql").waitFor();
  await shot(ann, "rec-1-job");
  await ann.getByRole("button", { name: "Add Cara Cole to this job" }).click();
  await heading(ann, "Cara Cole for Java Developer");
  const submission = ann.url();
  step("a job shows who matches, and a match can be put forward");

  await button(ann, "Move").click();
  await ann.getByText("Not ready to send. Still missing: Candidate consent, Work authorization documents").waitFor();
  await shot(ann, "rec-2-blocked");
  step("nothing can be sent before the checks");

  await ann.goto(cara);
  const check = async (label, result, evidence, until) => {
    const row = ann.getByRole("listitem").filter({ has: ann.getByText(label, { exact: true }) });
    if (!(await row.locator("details").evaluate((d) => d.open))) await row.locator("summary").click();
    await row.getByLabel("Result").selectOption({ label: result });
    await row.getByLabel(/^What you checked/).fill(evidence);
    if (until) await row.getByLabel("Valid until").fill(until);
    await button(row, "Save check").click();
    return row;
  };
  let row = await check("Candidate consent", "Verified", "");
  await row.getByText("Write what you checked").waitFor();
  assert.deepEqual(await row.getByLabel("Result").locator("option").allTextContents(), ["Verified"], "consent cannot be skipped");
  row = ann.getByRole("listitem").filter({ hasText: "Written employer or vendor authorization" });
  assert.deepEqual(await row.locator("option").allTextContents(), ["Verified"], "nor can the employer of a C2C candidate");
  for (const [label, result, evidence, until] of [
    ["Candidate consent", "Verified", "Signed consent form, emailed Dec 20"],
    ["Work authorization documents", "Verified", "Saw approval notice", day(20)],
    ["Outside-work permission", "Not required", "Works for the vendor only"],
    ["Written employer or vendor authorization", "Verified", "Letter from Vendor One"],
    ["Transfer eligibility", "Not required", "No transfer planned"],
  ]) {
    row = await check(label, result, evidence, until);
    await row.getByText(result, { exact: true }).first().waitFor();
    await row.getByText(evidence, { exact: false }).first().waitFor();
  }
  await ann.getByText("Ready to approve").waitFor();
  await button(ann, "Approve candidate").click();
  await ann.getByText("Approved by Ann").waitFor();
  await shot(ann, "rec-3-candidate");
  step("record every check, then approve by hand");

  await ann.goto(submission);
  await ann.locator("summary", { hasText: "Edit rate, vendor and notes" }).click();
  await ann.getByLabel("Rate submitted", { exact: true }).fill("80.10");
  await button(ann, "Save changes").click();
  await ann.getByText("$80.10/hr").waitFor();
  await ann.getByLabel("Right to represent").selectOption("signed");
  await ann.getByLabel("Candidate agreed to this job and rate on").fill(day(-1));
  await ann.getByLabel("I confirmed that the candidate is eligible for this job").check();
  await button(ann, "Save checks").click();
  await ann.getByText("A visa type alone is not enough.").nth(1).waitFor();
  await ann.getByLabel("How you confirmed they may work in this job").fill("Client accepts C2C, papers cover the site");
  await button(ann, "Save checks").click();
  await ann.getByText("Every check is done.").waitFor();
  await button(ann, "Move").click();
  await ann.getByText("Moved to Submitted.").waitFor();
  await ann.getByLabel("Rate submitted", { exact: true }).fill("90");
  await button(ann, "Save changes").click();
  await ann.getByText("This was already sent with these terms.").waitFor();
  step("confirm the job's own checks and send; the terms are then fixed");

  await ann.getByLabel("Date and time").fill(`${day(3)}T10:00`);
  await ann.getByLabel("Interviewer").fill("Priya");
  await button(ann, "Add interview").click();
  await ann.getByText("Video with Priya").waitFor();
  await ann.getByRole("main").getByText("Interviewing", { exact: true }).first().waitFor();
  await ann.goto(`${acme}/interviews`);
  await ann.getByRole("link", { name: "Cara Cole for Java Developer" }).click();
  await ann.getByText("Record the result").click();
  await ann.getByLabel("Result").selectOption("completed");
  await ann.getByLabel("Feedback").fill("Strong on SQL");
  await button(ann, "Save result").click();
  await ann.getByRole("listitem").getByText("Strong on SQL").first().waitFor();
  await ann.getByLabel("Offered to the candidate", { exact: true }).fill("70.10");
  await ann.getByLabel("Start date").fill(day(10));
  await button(ann, "Add offer").click();
  await ann.getByText("$70.10/hr").waitFor();
  await shot(ann, "rec-4-submission");
  await ann.getByRole("button", { name: "Mark offer as accepted" }).click();
  await button(ann, "Create placement").waitFor();
  assert.equal(await ann.getByLabel("First day").inputValue(), day(10), "the start date comes from the offer");
  await button(ann, "Create placement").click();
  await ann.getByRole("link", { name: "Active", exact: true }).click();
  await ann.getByRole("link", { name: "Cara Cole, Java Developer" }).waitFor();
  step("interview, offer, acceptance and placement");

  await ann.goto(acme);
  await ann.getByRole("link", { name: "Cara Cole: Work authorization documents" }).waitFor();
  await shot(ann, "rec-5-home");
  await api.pool.query("update public.candidate_checks set expires_on = current_date - 1 where kind = 'work_authorization'");
  await ann.goto(`${acme}/placements`);
  await ann.getByText("Renew: Work authorization documents").waitFor();
  await ann.goto(cara);
  await ann.getByText("A check expired").waitFor();
  step("papers that run out are shown on Home, the placement and the candidate");

  const join = async (name, role) => {
    await ann.goto(`${acme}/team`);
    const link = await invite(ann, `${name.toLowerCase()}@test.invalid`, role);
    const page = await person();
    await page.goto(link);
    await page.getByRole("link", { name: "Create a free account" }).click();
    await page.waitForURL(/signup/);
    await signUp(page, name);
    await button(page, "Join workspace").click();
    await page.waitForURL(acme);
    return page;
  };
  const pages = [cara, job, submission, ...["candidates", "jobs", "submissions", "interviews", "placements"].map((p) => `${acme}/${p}`)];
  for (const [name, role] of [["Mia", "Member"], ["Fred", "Finance"]]) {
    const page = await join(name, role);
    assert.equal(await page.getByRole("link", { name: "Candidates" }).count(), 0, `${role} has no recruiting menu`);
    for (const url of pages) {
      await page.goto(url);
      await heading(page, "Page not found");
      assert(!/Cara Cole/.test(await page.content()), "nothing leaks into the page");
    }
    await page.goto(`${acme}/companies`);
    await page.getByRole("link", { name: "Big Bank" }).click();
    await heading(page, "Big Bank");
    assert.equal(await page.getByText("Java Developer").count(), 0, `${role} sees no jobs on a client`);
  }
  const rita = await join("Rita", "Recruiter");
  await rita.goto(submission);
  await heading(rita, "Cara Cole for Java Developer");
  step("members and finance cannot see candidates; recruiters can");

  const omar = await person();
  await omar.goto(`${base}/signup`);
  await signUp(omar, "Omar");
  await omar.waitForURL(/\/app$/);
  for (const url of pages) {
    await omar.goto(url);
    await heading(omar, "Page not found");
  }
  await omar.goto(`${base}/workspaces`);
  await omar.waitForURL(/\/w\//);
  await omar.goto(`${omar.url()}/candidates`);
  await heading(omar, "Page not found");
  const { access_token } = await (await fetch("http://localhost:54999/auth/v1/token", { method: "POST", body: JSON.stringify({ email: "omar@test.invalid", password: "correct horse 1" }) })).json();
  const call = (path, init = {}) =>
    fetch(`http://localhost:54999/rest/v1/${path}`, { ...init, headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json", prefer: "return=representation" } });
  for (const t of ["candidates", "candidate_checks", "jobs", "submissions", "interviews", "offers", "placements"]) assert.deepEqual(await (await call(t)).json(), [], `${t} of another company`);
  assert.equal((await call("rpc/approve_candidate", { method: "POST", body: JSON.stringify({ p_candidate: cara.split("/").at(-1), p_approve: false }) })).status, 400);
  step("another company sees nothing, even through the data API");

  await ann.goto(`${acme}/placements`);
  await ann.getByText("End or cancel").click();
  await ann.getByLabel("Last day").fill(day(100));
  await ann.getByLabel("Reason").fill("Contract finished");
  await button(ann, "Close placement").click();
  await ann.getByText("Contract finished").waitFor();
  await ann.goto(`${acme}/settings`);
  for (const t of ["approved the candidate Cara Cole", "moved Cara Cole for Java Developer from Prospect to Submitted", "placed Cara Cole in Java Developer", "ended the placement of Cara Cole in Java Developer: Contract finished"]) await ann.getByText(t).waitFor();
  await ann.goto(`${acme}/contacts`);
  await ann.getByRole("link", { name: "Cara Cole" }).click();
  await ann.getByRole("button", { name: "Delete Cara Cole" }).click();
  await ann.getByText("Recruiting records use this, so it cannot be deleted.").waitFor();
  await ann.setViewportSize({ width: 390, height: 800 });
  for (const url of [acme, ...pages]) {
    await ann.goto(url);
    assert(await ann.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scrolling on a phone: ${url}`);
  }
  await shot(ann, "rec-6-phone");
  step("ending a placement keeps the history; pages fit a phone");

  // Refusals that the test asked for; anything else means that a page asked for something that does not exist.
  const unexpected = api.apiErrors.filter((e) => !/Not ready to send|Write what you checked|visa type alone|already sent with these terms|do not have access|candidates_contact_id/.test(e));
  assert.deepEqual(unexpected, []);
});
