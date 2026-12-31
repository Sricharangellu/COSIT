// Adding and importing jobs, duplicates, confirmed facts and the score. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

const JD = `About us
We use Rust everywhere.
Requirements
5+ years of experience building software
Strong Python and PyTorch
Nice to have
Kubernetes or JAX
Benefits
We do not offer visa sponsorship.
<script>window.hacked = true</script>`;

await runInBrowser(
  "Job intake test",
  async ({ api, base, person, shot, signUp, step }) => {
    const sql = async (text, values) => (await api.pool.query(text, values)).rows;
    const ann = await person();
    const open = async (page, path) => {
      await page.goto(base + path);
      await page.locator("main h1").first().waitFor();
    };
    const card = (title) => ann.locator("section").filter({ has: ann.getByRole("heading", { name: title, exact: true }) });
    const onJob = () => ann.waitForURL(/jobs\/[0-9a-f-]{36}/);
    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();

    const fill = async (values) => {
      await open(ann, "/app/jobs/new?by=hand");
      for (const [label, value] of Object.entries(values)) await ann.getByLabel(label, { exact: true }).fill(value);
      await ann.getByRole("button", { name: "Save job" }).click();
    };
    await open(ann, "/app/jobs/new");
    await ann.getByLabel("Paste the text of the posting").fill(JD);
    await ann.getByRole("button", { name: "Read the posting" }).click();
    await ann.getByText("Nothing is saved yet. Check what we read, then save.").waitFor();
    assert.equal(await ann.getByLabel("Required skills").inputValue(), "PyTorch, Python");
    assert.equal(await ann.getByLabel("Description", { exact: true }).inputValue(), JD);
    for (const [label, value] of [["Job title", "Senior ML Engineer"], ["Company", "Example Labs"], ["Pay from (USD)", "200"], ["Pay to (USD)", "100"]]) await ann.getByLabel(label, { exact: true }).fill(value);
    await ann.getByRole("button", { name: "Save job" }).click();
    await ann.getByText("The lowest pay is above the highest").waitFor();
    await ann.getByLabel("Pay from (USD)").fill("150,000");
    await ann.getByLabel("Pay to (USD)").fill("180,000");
    await ann.getByLabel("Work mode").selectOption("remote");
    await ann.getByLabel("Job posting link").fill("https://a.test/jobs/1");
    await ann.getByRole("button", { name: "Save job" }).click();
    await onJob();
    const jobUrl = ann.url().split("?")[0];
    assert.equal(await ann.getByLabel("Required skills").inputValue(), "PyTorch, Python");
    assert.equal(await ann.getByLabel("Preferred skills").inputValue(), "JAX, Kubernetes");
    assert.equal(await ann.getByLabel("Years of experience").inputValue(), "5");
    await card("Match").getByText("Not scored").waitFor();
    await ann.getByText("Only 0 of 100 points can be judged").waitFor();
    await ann.getByText("$150,000/yr to $180,000/yr").waitFor();
    assert.equal(await ann.evaluate(() => window.hacked), undefined, "a description is text, never code");
    assert.deepEqual(await sql("select name, kind from public.companies"), [{ name: "Example Labs", kind: "employer" }]);
    step("a pasted job is read, and nothing is assumed about the person");

    await fill({ "Job title": "Sr. Machine Learning Engineer", Company: "example labs, inc.", "Job posting link": "https://b.test/jobs/9" });
    await ann.getByText("You may already have this job").waitFor();
    await ann.getByRole("button", { name: "Same job: add the link to it" }).click();
    await ann.waitForURL(jobUrl);
    assert.equal(await ann.getByRole("link", { name: "Link 2" }).getAttribute("href"), "https://b.test/jobs/9");
    await fill({ "Job title": "Something else", "Job posting link": "http://www.b.test/jobs/9/?utm_source=x" });
    await ann.getByText("Matches: same link.").waitFor();
    assert.equal(await ann.getByRole("button", { name: /add the link/ }).count(), 0);
    await ann.getByRole("button", { name: "Save as a new job" }).click();
    await onJob();
    await ann.getByText("You may have this job twice").waitFor();
    assert.deepEqual(await sql("select count(*)::int as n from public.jobs"), [{ n: 2 }]);
    await ann.getByRole("button", { name: "Delete job" }).click();
    await ann.getByRole("button", { name: "Delete job" }).click();
    await ann.waitForURL(/\/app\/jobs$/);
    step("a known job is pointed out, and its second link is kept");

    // What Ann looks for, and what she can show.
    await open(ann, "/app/settings");
    await ann.getByLabel("Target roles").fill("Machine Learning Engineer\nData Analyst");
    await ann.getByLabel("Senior or lead").check();
    await ann.getByLabel("Remote").check();
    await ann.getByLabel("Years of experience").fill("6");
    await ann.getByLabel("Lowest pay (USD)").fill("200000");
    await ann.getByText("How much each part counts").click();
    await ann.getByLabel("Role", { exact: true }).fill("50");
    await ann.getByRole("button", { name: "Save what you look for" }).click();
    await ann.getByText("The six numbers must add up to 100").waitFor();
    await ann.getByLabel("Role", { exact: true }).fill("25");
    await ann.getByRole("button", { name: "Save what you look for" }).click();
    await ann.getByText("Saved.").waitFor();
    await ann.getByRole("link", { name: "Skills and experience" }).click();
    await ann.getByLabel("Add skills").fill("python, PyTorch, Python");
    await ann.getByRole("button", { name: "Add skills" }).click();
    await ann.getByText("2 added.").waitFor();
    await ann.goto(jobUrl);
    await card("Match").getByText("You have no confirmed skills yet").waitFor();
    await open(ann, "/app/profile-facts");
    for (const skill of ["PyTorch", "python"]) {
      await ann.getByRole("button", { name: `Confirm ${skill}` }).click();
      await ann.getByRole("button", { name: `Confirm ${skill}` }).waitFor({ state: "detached" });
    }
    await ann.getByLabel("Title", { exact: true }).fill("Demo");
    await ann.getByLabel("Skills it shows").fill("Python");
    await ann.getByLabel(/^This is true/).last().check();
    await ann.getByRole("button", { name: "Add", exact: true }).click();
    await card("Project").getByText("Confirmed").waitFor();
    await shot(ann, "job-intake-facts");
    await ann.goto(jobUrl);
    await card("Match").getByText("95 Excellent").waitFor();
    for (const text of ["We do not offer visa sponsorship", "Pays up to $180,000, below your minimum of $200,000", "Python: Demo", "Required and confirmed: PyTorch, Python."])
      await card("Match").getByText(text).waitFor();
    await shot(ann, "job-intake-match");
    step("the score appears only from confirmed facts, with its reasons and warnings");

    await ann.getByLabel("Required skills").fill("Python, COBOL");
    await ann.getByRole("button", { name: "Save requirements" }).click();
    await card("Match").getByText("85 Excellent").waitFor();
    await ann.getByLabel("Stage", { exact: true }).selectOption("approved");
    await ann.getByText(/When you chose approved on .*: 85/).waitFor();
    const skills = async () => (await sql("select skills from public.jobs where title = 'Senior ML Engineer'"))[0].skills;
    const readAgain = ann.getByRole("button", { name: "Read the description again" });
    await ann.getByLabel("Required skills").fill("Python, COBOL, Go");
    await readAgain.click();
    await ann.getByText("Changed: required skills. Check the fields, then press Save requirements.").waitFor();
    await ann.getByText("Before: Python, COBOL, Go").waitFor();
    assert.equal(await ann.getByLabel("Required skills").inputValue(), "PyTorch, Python");
    await shot(ann, "job-intake-read-again");
    await readAgain.click();
    await ann.getByText("Before: Python, COBOL, Go").waitFor(); // read twice: the first text is still the one to go back to
    await ann.getByRole("button", { name: "Undo", exact: true }).click();
    assert.equal(await ann.getByLabel("Required skills").inputValue(), "Python, COBOL, Go", "what was typed comes back");
    assert.equal(await ann.getByText("Check the fields, then press").count(), 0);
    assert(await readAgain.evaluate((b) => b === document.activeElement), "the keyboard stays in the form");
    await readAgain.click();
    await ann.getByText("Before: Python, COBOL, Go").waitFor();
    await ann.reload();
    assert.equal(await ann.getByLabel("Required skills").inputValue(), "Python, COBOL");
    assert.deepEqual(await skills(), ["Python", "COBOL"], "reading saves nothing");
    await card("Match").getByText("85 Excellent").waitFor();
    // Back to the saved words by hand: saved, and the review is over although the page has nothing new to show.
    await readAgain.click();
    await ann.getByLabel("Required skills").fill("Python, COBOL");
    await ann.getByRole("button", { name: "Save requirements" }).click();
    await card("What it asks for").getByText("Saved.", { exact: true }).waitFor();
    await ann.getByText("Check the fields, then press").waitFor({ state: "detached" });
    await readAgain.click();
    await card("What it asks for").getByText("Saved.", { exact: true }).waitFor({ state: "detached" });
    await ann.getByRole("button", { name: "Save requirements" }).click();
    await card("Match").getByText("95 Excellent").waitFor();
    assert.deepEqual(await skills(), ["PyTorch", "Python"]);
    await ann.getByText(/When you chose approved on .*: 85/).click();
    await ann.getByText(/Required, not confirmed: COBOL/).waitFor();
    step("reading the description again only fills the form, corrected skills change the score, and a decision keeps the score it was made with");

    const csv = `title,company,urls,work_mode,employment_type,salary,description
ML Engineer,Example Labs,https://a.test/jobs/1/,,,,
Data Analyst,New Co,https://c.test/1 https://c.test/2,remote,unknown,"$100,000 - $120,000 USD","Requirements
Python"
Chef,Kitchen,https://c.test/3,onsite,FullTime,£30K,
Senior ML Engineer,Example Labs,https://c.test/4,,,,
Data Analyst,New Co,https://c.test/2,,,,
,Nameless,,,,,
=1+1,"Evil, LLC",,,,,<img src=x onerror=alert(1)>`;
    const upload = async (text) => {
      await open(ann, "/app/jobs/import");
      await ann.getByLabel("CSV file").setInputFiles({ name: "jobs.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
      await ann.getByRole("button", { name: "Import jobs" }).click();
      return ann.locator("main [role=status], main form [role=alert]").first().innerText();
    };
    const first = await upload(csv);
    assert.match(first, /^4 jobs imported, 3 skipped\./);
    for (const line of ["Row 2, ML Engineer, Example Labs: skipped. Same link as a job you already have", "Row 6, Data Analyst, New Co: skipped. Same link as row 3", "Row 7, Nameless: skipped. Job title is required", "Row 5, Senior ML Engineer, Example Labs: added, but it has the same title and company as a job you already have"])
      assert(first.includes(line), `${line}\n---\n${first}`);
    assert.match(await upload(csv), /^0 jobs imported, 7 skipped\./);
    assert.match(await upload(Buffer.from([0xff, 0xfe, 0x00])), /not a CSV text file/);
    assert.deepEqual((await sql("select employment_type, salary_min::int, more_links from public.jobs where title = 'Data Analyst'"))[0], { employment_type: null, salary_min: 100000, more_links: ["https://c.test/2"] });
    step("a file is imported once, and every skipped row says why");

    await open(ann, "/app/jobs");
    const scored = await ann.locator("main ul.grid li").allInnerTexts();
    assert.match(scored[0], /Data Analyst[\s\S]*100 Excellent/, "years and level are unknown here, so they do not count against it");
    assert.match(scored[1], /Senior ML Engineer[\s\S]*95 Excellent/, "the best matches come first");
    await shot(ann, "job-intake-list");
    await open(ann, "/app/today");
    assert.match((await card("New jobs to review").getByRole("listitem").allInnerTexts())[0], /Data Analyst at New Co/);
    await ann.setViewportSize({ width: 375, height: 800 });
    for (const [path, name] of [[new URL(jobUrl).pathname, "job"], ["/app/jobs/new", "new"], ["/app/jobs/new?by=hand", "form"], ["/app/jobs/import", "import"], ["/app/profile-facts", "facts"], ["/app/settings", "settings"]]) {
      await open(ann, path);
      assert(await ann.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${path} does not scroll sideways on a phone`);
      await shot(ann, `job-intake-phone-${name}`);
    }
    step("the best matches come first, and it fits a phone");

    const bob = await person();
    await bob.goto(`${base}/signup`);
    await signUp(bob, "Bob");
    await bob.getByRole("heading", { name: /^Welcome/ }).waitFor();
    await open(bob, "/app/profile-facts");
    await bob.getByText("Skills (0)").waitFor();
    await open(bob, "/app/jobs?status=all");
    await bob.getByText("Jobs (0)").waitFor();
    // The status is already sent as 200 when the page finds no such job, so check what arrives.
    const sent = await (await bob.goto(jobUrl)).text();
    assert.doesNotMatch(sent, /ML Engineer|Example Labs|PyTorch|sponsorship/, "nothing of the job is sent");
    await bob.getByText(/not found|could not be found|doesn.t exist/i).first().waitFor();
    step("another person sees none of it");
  },
  { companies: false, jobSearch: true },
);
