// Resume versions, files, comparing, and the resume used for an application. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { runInBrowser } from "./harness.mjs";

const sha = (b) => createHash("sha256").update(b).digest("hex");
// Invented files. Random bytes show that nothing on the way changes them.
const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(700_000)]);
const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from("word/document.xml"), randomBytes(5000)]);

await runInBrowser(
  "Job resumes test",
  async ({ api, base, person, shot, signUp, step }) => {
    const sql = async (text, values) => (await api.pool.query(text, values)).rows;
    const ann = await person();
    const open = async (page, path) => {
      await page.goto(base + path);
      await page.locator("main h1").first().waitFor();
    };
    const card = (title) => ann.locator("section").filter({ has: ann.getByRole("heading", { name: title }) });
    await ann.goto(`${base}/signup`);
    await signUp(ann, "Ann");
    await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();

    await ann.getByRole("link", { name: "Resumes", exact: true }).click();
    await ann.getByText("No resumes yet").waitFor();
    await ann.getByLabel("Name").fill("Master resume");
    await ann.getByRole("button", { name: "Create resume" }).click();
    await ann.waitForURL(/resumes\/[0-9a-f-]{36}/);
    const masterUrl = ann.url();
    const addVersion = async ({ file, text, note }) => {
      const form = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Add version" }) });
      if (file) await form.getByLabel("File").setInputFiles(file);
      if (text !== undefined) await form.getByLabel("Text").fill(text);
      await form.getByLabel("What changed").fill(note);
      await form.getByRole("button", { name: "Add version" }).click();
      return form.locator("[role=status], [role=alert]").first().innerText();
    };
    assert.match(await addVersion({ note: "Nothing in it" }), /Choose a file, paste the text, or both/);
    assert.match(await addVersion({ note: "A web page", file: { name: "cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("<html>") } }), /Use a PDF or a Word file/);
    assert.match(await addVersion({ note: "Large", file: { name: "cv.pdf", mimeType: "application/pdf", buffer: Buffer.concat([pdf, pdf]) } }), /larger than 1 MB/);
    await ann.reload();
    assert.match(await addVersion({ note: "First version", text: "Data engineer\nPython and SQL\nReading", file: { name: "Résumé 'Ann' (1).pdf", mimeType: "application/pdf", buffer: pdf } }), /Version added/);
    await ann.getByText("Versions (1)").waitFor();
    assert.match(await addVersion({ note: "Added Spark", text: "Data engineer\nPython, SQL and Spark\nReading", file: { name: "resume.docx", mimeType: "x/y", buffer: docx } }), /Version added/);
    await ann.getByText("Versions (2)").waitFor();
    await ann.getByText("Made from Master resume, version 1").waitFor();
    step("versions are added, and files that are not a resume are refused");

    const get = async (n) => {
      const [download] = await Promise.all([ann.waitForEvent("download"), ann.getByRole("link", { name: `Download version ${n}` }).click()]);
      return { name: download.suggestedFilename(), hash: sha(await readFile(await download.path())) };
    };
    assert.equal((await get(1)).hash, sha(pdf));
    assert.deepEqual(await get(2), { name: "resume.docx", hash: sha(docx) });
    const file1 = await ann.getByRole("link", { name: "Download version 1" }).getAttribute("href");
    const headers = (await ann.request.get(base + file1)).headers();
    assert.match(headers["content-disposition"], /^attachment; filename="resume\.pdf"; filename\*=UTF-8''R%C3%A9sum%C3%A9%20%27Ann%27%20%281%29\.pdf$/);
    assert.match(headers["cache-control"], /no-store/);
    assert.equal(headers["content-security-policy"], "sandbox; default-src 'none'", "the file keeps its own stricter policy");
    step("a download is exactly the file that was uploaded");

    await ann.getByRole("button", { name: "Compare" }).click();
    await ann.waitForURL(/from=/);
    const differences = await ann.getByRole("region", { name: "Differences" }).innerText();
    assert.match(differences, /Removed:\s*Python and SQL/);
    assert.match(differences, /Added:\s*Python, SQL and Spark/);
    await shot(ann, "job-resumes-versions");
    step("two versions are compared");

    // A resume for a role, and the choice on an application.
    await open(ann, "/app/resumes");
    await ann.getByLabel("Name").fill("Backend resume");
    await ann.getByLabel("What it is for").selectOption("job");
    await ann.getByRole("button", { name: "Create resume" }).click();
    await ann.getByText("Say why this job needs its own resume").waitFor();
    await ann.getByLabel("What it is for").selectOption("role");
    await ann.getByLabel("Target role").fill("Backend Engineer");
    await ann.getByRole("button", { name: "Create resume" }).click();
    await ann.waitForURL(/resumes\/[0-9a-f-]{36}/);
    assert.match(await addVersion({ note: "For backend work", text: "Java, Docker" }), /Version added/);
    await ann.goto(`${base}/app/jobs/new`);
    await ann.getByLabel("Paste the text of the posting").fill("Requirements\nPython, Spark and Airflow");
    await ann.getByRole("button", { name: "Read the posting" }).click();
    await ann.getByLabel("Job title").fill("Data Engineer");
    await ann.getByRole("button", { name: "Save job" }).click();
    await ann.waitForURL(/jobs\/[0-9a-f-]{36}/);
    const jobUrl = ann.url().split("?")[0];
    await card("Resume").getByText("Master resume, version 2").waitFor();
    await card("Resume").getByText("It names Python, Spark. It does not name Airflow. Add only what is true.").waitFor();
    const form = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Add submission" }) });
    assert.equal(await form.getByLabel("Resume used").inputValue(), "", "a suggestion is never chosen for the person");
    await form.getByLabel("Resume used").selectOption({ label: "Master resume, version 2 (suggested)" });
    await form.getByLabel("What you tailored").fill("Spark first");
    await form.getByLabel("Status").selectOption("submitted");
    await shot(ann, "job-resumes-job");
    await form.getByRole("button", { name: "Add submission" }).click();
    await ann.getByText("Resume: Master resume, version 2").waitFor();
    await ann.getByText("Tailored: Spark first").waitFor();
    const [used] = await sql("select abs(resume_used_on - current_date) as days from public.submissions");
    assert(used.days <= 1);
    step("the job page suggests a resume with its reason, and the application keeps what was sent");

    await ann.goto(masterUrl);
    await ann.getByText("Used for Data Engineer").waitFor();
    // Version 1 was not used, but version 2 is made from it.
    await ann.getByLabel("Delete version 1").click();
    await ann.getByRole("button", { name: "Delete version 1" }).click();
    await ann.getByText("Another version is based on this one").waitFor();
    assert.equal(await ann.getByLabel("Delete version 2").count(), 0);
    assert.match(await addVersion({ note: "A mistake", text: "x" }), /Version added/);
    await ann.getByLabel("Delete version 3").click();
    await ann.getByRole("button", { name: "Delete version 3" }).click();
    await ann.getByText("Versions (2)").waitFor();
    assert.match(await addVersion({ note: "The right one", text: "y" }), /Version added/);
    await ann.getByText("Version 4").first().waitFor();
    step("a mistake can be deleted, a used version cannot, and numbers are not reused");

    await ann.setViewportSize({ width: 375, height: 800 });
    for (const [path, name] of [["/app/resumes", "list"], [new URL(masterUrl).pathname, "versions"], [new URL(jobUrl).pathname, "job"]]) {
      await open(ann, path);
      assert(await ann.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${path} does not scroll sideways on a phone`);
      await shot(ann, `job-resumes-phone-${name}`);
    }
    await open(ann, "/privacy");
    await ann.getByText("If you upload a resume").waitFor();
    await ann.getByText("and so do the resumes used for them").waitFor();
    step("it fits a phone, and the privacy page says what is stored");

    const bob = await person();
    await bob.goto(`${base}/signup`);
    await signUp(bob, "Bob");
    await bob.getByRole("heading", { name: /^Welcome/ }).waitFor();
    await open(bob, "/app/resumes");
    await bob.getByText("No resumes yet").waitFor();
    assert.equal((await bob.request.get(base + file1)).status(), 404);
    assert.doesNotMatch(await (await bob.request.get(masterUrl)).text(), /Master resume|Spark/);
    const visitor = await person();
    const answer = await visitor.request.get(base + file1);
    assert.match(answer.url(), /\/login/);
    step("another person and a visitor cannot get the file");
  },
  { companies: false, jobSearch: true },
);
