// Application details, history, and the export of everything. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCsv } from "../../src/lib/csv.ts";
import { moveTo, runInBrowser } from "./harness.mjs";

const sha = (b) => createHash("sha256").update(b).digest("hex");
const day = (ago) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() - ago * 86_400_000));
const TABLES = {
  companies: "companies", contacts: "contacts", jobs: "jobs", applications: "submissions", interviews: "interviews", "interview-questions": "interview_questions",
  tasks: "tasks", activity: "activities", history: "job_events", scores: "job_scores", "skills-and-experience": "profile_facts", preferences: "search_preferences",
  resumes: "resumes", "resume-versions": "resume_versions", "saved-views": "saved_views",
};
const BY_PERSON = ["saved_views"];
const dir = mkdtempSync(join(tmpdir(), "cosit-export-"));

try {
  await runInBrowser(
    "Job applications test",
    async ({ api, base, person, shot, signUp, step }) => {
      const sql = async (text, values) => (await api.pool.query(text, values)).rows;
      const open = async (page, path) => {
        await page.goto(base + path);
        await page.locator("main h1").first().waitFor();
      };
      const card = (page, title) => page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      const start = async (name) => {
        const page = await person();
        await page.goto(`${base}/signup`);
        await signUp(page, name);
        await page.getByRole("heading", { name: /^Welcome/ }).waitFor();
        const [me] = await sql("select w.id as ws, u.id as uid from public.workspaces w join auth.users u on u.id = w.created_by where w.type = 'personal' and u.email = $1", [`${name.toLowerCase()}@test.invalid`]);
        return { page, ...me };
      };
      const { page: ann, ws, uid } = await start("Ann");

      // Two resume versions, one with a file. Invented.
      const [{ id: resume }] = await sql("insert into public.resumes (workspace_id, name, kind) values ($1, 'Résumé: Ann/2026', 'master') returning id", [ws]);
      const version = async (note, text, file) => {
        const [{ id }] = await sql(
          "insert into public.resume_versions (workspace_id, resume_id, number, change_note, content, file_name, file_type, file_size, file_sha256) values ($1, $2, 0, $3, $4, $5, $6, $7, $8) returning id",
          [ws, resume, note, text, file && "cv.pdf", file && "pdf", file?.length, file && sha(file)],
        );
        if (file) await sql("insert into public.resume_files (version_id, workspace_id, data) values ($1, $2, $3)", [id, ws, file]);
        return id;
      };
      await version("First", "Python", Buffer.from("%PDF-1.7 one"));
      await version("Second", 'Python, "SQL"\n=Spark', null);
      const [{ id: vendor }] = await sql("insert into public.companies (workspace_id, user_id, name, kind) values ($1, $2, 'Vendör, Inc', 'vendor') returning id", [ws, uid]);

      await ann.goto(`${base}/app/jobs/new?by=hand`);
      await ann.getByLabel("Job title").fill("Data Engineer");
      await ann.getByRole("button", { name: "Save job" }).click();
      await ann.waitForURL(/jobs\/[0-9a-f-]{36}/);
      const jobUrl = new URL(ann.url()).pathname;
      const add = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Add submission" }) });
      await add.getByLabel("Vendor", { exact: true }).selectOption(vendor);
      await add.getByLabel("Date sent").fill(day(8));
      await add.getByLabel("Where you applied").fill("careers.example.com");
      await add.getByLabel("Confirmed on").fill(day(9));
      await add.getByLabel("Confirmation number").fill("REQ-77");
      const refused = async (text) => {
        await add.getByRole("button", { name: "Add submission" }).click();
        await add.getByText(text).first().waitFor();
      };
      await refused("A prospect was not sent yet");
      await add.getByLabel("Status").selectOption("submitted");
      await refused("The confirmation cannot be before the date sent");
      await add.getByLabel("Confirmed on").fill("");
      await add.getByLabel("Date sent").fill(day(-2));
      await refused("The date sent cannot be in the future");
      assert.equal((await sql("select 1 from public.submissions")).length, 0);
      await add.getByLabel("Date sent").fill(day(8));
      await add.getByLabel("Resume used").selectOption({ label: "Résumé: Ann/2026, version 1" });
      await add.getByRole("button", { name: "Add submission" }).click();
      await ann.getByText("Applied at careers.example.com · No confirmation yet · Number REQ-77").waitFor();
      const saved = async () => (await sql("select submitted_at, confirmed_on::text, portal, confirmation_ref, status from public.submissions"))[0];
      assert.equal(new Intl.DateTimeFormat("en-CA").format((await saved()).submitted_at), day(8));
      step("an application is recorded with the day it was sent, and impossible dates are refused");

      await open(ann, "/app/today");
      await ann.getByText("Follow up: Data Engineer", { exact: true }).waitFor();
      await ann.getByText("Via Vendör, Inc, no confirmation yet").waitFor();
      await ann.getByText("Overdue", { exact: true }).waitFor(); // sent 8 days ago, due after 7
      await open(ann, "/app");
      const weeks = await ann.locator("tbody tr").evaluateAll((rows) => rows.map((r) => Number(r.querySelector("td").innerText)));
      const monday = (d) => new Date(d + "T00:00:00Z").getTime() - ((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7) * 86_400_000;
      const back = (monday(day(0)) - monday(day(8))) / (7 * 86_400_000);
      assert.deepEqual(weeks, Array.from({ length: 8 }, (_, i) => (i === 7 - back ? 1 : 0)), "counted in the week it was sent");
      step("the follow-up and the weekly numbers use the date sent");

      const [{ id: application }] = await sql("select id from public.submissions");
      const pageUrl = `/app/submissions/${application}`;
      await open(ann, pageUrl);
      await ann.getByText("Edit submission").click();
      const edit = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Save submission" }) });
      const before = (await saved()).submitted_at;
      assert.equal(await edit.getByLabel("Date sent").inputValue(), day(8));
      await edit.getByLabel("Confirmed on").fill(day(7));
      await edit.getByLabel("Resume used").selectOption({ label: "Résumé: Ann/2026, version 2" });
      await edit.getByRole("button", { name: "Save submission" }).click();
      await edit.getByText("Saved.", { exact: true }).waitFor();
      const used = ann.locator("dl > div").filter({ has: ann.getByText("Resume used", { exact: true }) });
      assert.match(await used.innerText(), /Résumé: Ann\/2026, version 2$/);
      const jobTab = await ann.context().newPage();
      await open(jobTab, jobUrl);
      await jobTab.getByText(/· Confirmed [A-Z][a-z]{2} \d+/).waitFor();
      assert.equal((await saved()).submitted_at.getTime(), before.getTime(), "an unchanged day keeps its time");
      // On the page of the submission, with its edit form open.
      await moveTo(ann.locator("main"), "interview");
      await card(ann, "Timeline").getByText("Status changed from Submitted to Interview").waitFor();
      await open(jobTab, jobUrl);
      const lines = (page = ann, name = "History") => card(page, name).getByRole("listitem").evaluateAll((items) => items.map((i) => i.querySelector("p").innerText));
      const [year, month, date] = day(8).split("-").map(Number);
      const sentOn = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: year === new Date().getFullYear() ? undefined : "numeric" }).format(Date.UTC(year, month - 1, date));
      const details = [
        "Status changed from Submitted to Interview",
        "Resume changed from Résumé: Ann/2026, version 1 to Résumé: Ann/2026, version 2",
        `Date sent set to ${sentOn}`, // it was sent on an earlier day than it was added
        "Resume chosen: Résumé: Ann/2026, version 1",
        "Submission added as Submitted",
      ];
      assert.deepEqual(await lines(ann, "Timeline"), details);
      assert.equal(await card(ann, "Timeline").getByRole("link", { name: "Résumé: Ann/2026, version 2" }).getAttribute("href"), `/app/resumes/${resume}`);
      // The job has the main steps, and leads to the rest.
      const expected = [...details.filter((l) => !l.startsWith("Resume")), "Job added"];
      await card(jobTab, "History").getByText(expected[0]).waitFor();
      assert.deepEqual(await lines(jobTab), expected);
      assert.match(await card(jobTab, "History").getByRole("listitem").first().innerText(), /\d{1,2}:\d{2} [AP]M · Vendör, Inc · you$/);
      assert.match(await card(jobTab, "History").getByRole("link", { name: "Vendör, Inc", exact: true }).first().getAttribute("href"), /^\/app\/submissions\/[0-9a-f-]{36}\?from=/);
      assert.equal(await jobTab.getByText("older than its history").count(), 0);
      await shot(jobTab, "job-applications-job");
      step("the history shows every change once, newest first");

      await edit.getByLabel("Notes").fill("Call on Monday");
      await edit.getByRole("button", { name: "Save submission" }).click();
      for (let i = 0; !(await sql("select 1 from public.submissions where notes = 'Call on Monday'")).length; i++) {
        assert(i < 50, "saved within 5 seconds");
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.equal((await saved()).status, "interviewing", "an open form does not bring back the old status");
      await card(ann, "Timeline").getByText("Notes updated").waitFor();
      assert.deepEqual((await lines(ann, "Timeline")).slice(0, 2), ["Notes updated", details[0]], "that the notes changed, not what they say");
      assert.equal((await card(ann, "Timeline").innerText()).includes("Call on Monday"), false);
      await open(jobTab, jobUrl);
      assert.deepEqual(await lines(jobTab), expected, "notes stay with the submission");
      await jobTab.close();
      step("saving an open form keeps a status that was changed outside it");

      // Set back to correct a mistake: neither date stays.
      await moveTo(ann.locator("main"), "new", { asks: true });
      await card(ann, "Timeline").getByText("Status changed from Interview to New opportunity").waitFor();
      const cleared = await saved();
      assert.deepEqual([cleared.submitted_at, cleared.confirmed_on, cleared.portal], [null, null, "careers.example.com"]);
      assert.deepEqual([await edit.getByLabel("Date sent").inputValue(), await edit.getByLabel("Confirmed on").inputValue()], ["", ""]);
      await moveTo(ann.locator("main"), "submitted", { asks: true });
      await card(ann, "Timeline").getByText("Status changed from New opportunity to Submitted").waitFor();
      // A vendor that was deleted before 20270102000000_keep_sent_companies.sql: the history does not turn the submission into a direct application.
      const [{ id: gone }] = await sql("insert into public.companies (workspace_id, user_id, name, kind) values ($1, $2, 'Short Lived', 'vendor') returning id", [ws, uid]);
      await sql("update public.submissions set vendor_id = $1, rate = 65, rtr = 'signed'", [gone]);
      await sql("alter table public.companies disable trigger companies_keep_sent");
      await sql("delete from public.companies where id = $1", [gone]);
      await sql("alter table public.companies enable trigger companies_keep_sent");
      await ann.reload();
      await card(ann, "Timeline").getByText("Vendor was removed").waitFor();
      assert.deepEqual((await lines(ann, "Timeline")).slice(0, 4), ["Vendor was removed", "Vendor changed from Vendör, Inc to Short Lived", "Rate set to $65.00/hr", "RTR signed"]);
      assert.match(await card(ann, "Timeline").getByRole("listitem").first().innerText(), /[AP]M · person not recorded$/);
      await open(ann, jobUrl);
      assert.match(await card(ann, "History").getByRole("listitem").first().innerText(), /^Date sent set to [^]*[AP]M · without a vendor · you$/);
      await sql("update public.submissions set vendor_id = $1, rate = null, rtr = 'not_requested'", [vendor]);
      step("rate, RTR and a removed vendor are in the history, and a change without a person says so");
      const [old] = await sql("insert into public.jobs (workspace_id, user_id, title) values ($1, $2, 'Older job') returning id", [ws, uid]);
      await sql("delete from public.job_events where job_id = $1", [old.id]);
      await open(ann, `/app/jobs/${old.id}`);
      await ann.getByText("This job is older than its history. Earlier changes were not recorded.").waitFor();
      step("a status set back clears the dates, and an old job says that its history is not complete");

      // One record of every other kind, more than one page of tasks, and what must stay out.
      const [{ id: sub }] = await sql("select id from public.submissions");
      const [{ id: rita }] = await sql("insert into public.contacts (workspace_id, user_id, full_name, phone, company_id, tags) values ($1, $2, 'Rita', '+1 (555) 010-2030', $3, '{a,b}') returning id", [ws, uid, vendor]);
      await sql("update public.submissions set recruiter_id = $1", [rita]);
      const [{ id: interview }] = await sql("insert into public.interviews (workspace_id, user_id, submission_id, starts_at, kind) values ($1, $2, $3, now(), 'phone') returning id", [ws, uid, sub]);
      await sql("insert into public.interview_questions (workspace_id, interview_id, kind, question) values ($1, $2, 'coding', 'Reverse a list?')", [ws, interview]);
      await sql("insert into public.activities (workspace_id, user_id, kind, summary) values ($1, $2, 'note', E'=cmd|x\\nline \"two\"')", [ws, uid]);
      await sql("insert into public.job_scores (workspace_id, job_id, score, reasons, rules_version) values ($1, $2, 71, '[{\"part\":\"role\",\"why\":\"Same, title\"}]', 1)", [ws, old.id]);
      await sql("insert into public.profile_facts (workspace_id, kind, title, skills) values ($1, 'project', 'Forecast', '{Python,SQL}')", [ws]);
      await sql("insert into public.search_preferences (workspace_id, roles) values ($1, '{Data Engineer}') on conflict (workspace_id) do update set roles = excluded.roles", [ws]);
      await sql("insert into public.tasks (workspace_id, user_id, title) select $1, $2, 'Task ' || n from generate_series(1, 2345) n", [ws, uid]);
      await sql("insert into public.gmail_connections (user_id, google_email, refresh_token_enc) values ($1, 'ann@test.invalid', 'PLANTED-GMAIL-TOKEN')", [uid]);
      const [{ id: org }] = await sql("insert into public.workspaces (type, name, created_by) values ('organization', 'Org', $1) returning id", [uid]);
      await sql("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [org, uid]);
      await sql("insert into public.contacts (workspace_id, user_id, full_name) values ($1, $2, 'ORG-SECRET person')", [org, uid]);
      await sql("insert into public.saved_views (user_id, page, name, query) values ($1, 'submissions', 'Offers', 'stage=in:offer')", [uid]);
      const { page: bob, ws: bobWs, uid: bobId } = await start("Bob");
      await sql("insert into public.contacts (workspace_id, user_id, full_name) values ($1, $2, 'BOB-SECRET person')", [bobWs, bobId]);

      /** Clicks the button, unpacks the download with the system's own program, and returns the folder. */
      const download = async (page, name) => {
        await open(page, "/app/settings");
        const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download my data" }).click()]);
        assert.match(file.suggestedFilename(), /^cosit-export-\d{4}-\d{2}-\d{2}\.zip$/);
        const to = join(dir, `${name}.zip`);
        await file.saveAs(to);
        execFileSync("unzip", ["-tq", to]);
        execFileSync("unzip", ["-q", to, "-d", join(dir, name)]);
        return join(dir, name);
      };
      const everything = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), "utf8")).join("\n");
      const text = (v) => (v === null || (Array.isArray(v) && !v.length) ? "" : Array.isArray(v) && v.every((x) => typeof x === "string") ? v.join("\n") : typeof v === "object" ? JSON.stringify(v) : String(v));
      const plain = (v) => v.replace(/^'(?=[=+\-@\t\r])/, "");
      const out = await download(ann, "ann");
      let compared = 0;
      for (const [file, table] of Object.entries(TABLES)) {
        // As text, so that numbers and times are compared exactly as the data API writes them.
        const rows = await sql(`select to_jsonb(t) as r from public.${table} t where ${BY_PERSON.includes(table) ? "user_id" : "workspace_id"} = $1`, [BY_PERSON.includes(table) ? uid : ws]);
        assert(rows.length > 0, `the test has ${table}`);
        const [header, ...cells] = parseCsv(readFileSync(join(out, `${file}.csv`), "utf8"));
        assert.equal(cells.length, rows.length, file);
        const key = table === "search_preferences" ? null : header.indexOf("id");
        for (const { r } of rows) {
          const row = key === null ? cells[0] : cells.find((c) => c[key] === String(r.id));
          for (const [column, value] of Object.entries(r)) {
            if (column === "workspace_id" || column === "user_id") continue;
            assert(header.includes(column), `${file} has ${column}`);
            assert.equal(plain(row[header.indexOf(column)]), text(value), `${file} ${column}`);
            compared++;
          }
        }
      }
      const applications = parseCsv(readFileSync(join(out, "applications.csv"), "utf8"));
      const named = Object.fromEntries(applications[0].map((h, i) => [h, applications[1][i]]));
      assert.deepEqual([named.job_name, named.vendor_name, named.recruiter_name], ["Data Engineer", "Vendör, Inc", "Rita"]);
      assert.match(readFileSync(join(out, "contacts.csv"), "utf8"), /"\+1 \(555\) 010-2030"/);
      assert.match(readFileSync(join(out, "activity.csv"), "utf8"), /"'=cmd/);
      assert.match(readFileSync(join(out, "README.txt"), "utf8"), /tasks\.csv \(2345\)/);
      assert.equal(readdirSync(join(out, "resume-files")).length, 1);
      assert.equal(sha(readFileSync(join(out, "resume-files", readdirSync(join(out, "resume-files"))[0]))), sha(Buffer.from("%PDF-1.7 one")));
      const all = everything(out);
      assert.match(all, /Rita/);
      assert.doesNotMatch(all, /PLANTED-GMAIL-TOKEN|ORG-SECRET|BOB-SECRET/);
      step(`the export matches the database in ${compared} values, without the Gmail token, the organization or another person`);

      const bobs = everything(await download(bob, "bob"));
      assert.match(bobs, /BOB-SECRET/);
      assert.doesNotMatch(bobs, /Rita|Data Engineer|Forecast|ORG-SECRET/);
      const visitor = await person();
      assert.match((await visitor.request.get(`${base}/app/export`)).url(), /\/login/);
      step("another person gets only their own records, and a visitor gets none");

      // As many files as one person may have: 20 MB.
      const files = Array.from({ length: 19 }, (_, i) => Buffer.concat([Buffer.from("%PDF-1.7 "), Buffer.alloc(1_048_000, i + 1)]));
      let last;
      for (const [i, f] of files.entries()) last = await version(`Large ${i}`, null, f);
      const big = await download(ann, "big");
      const hashes = readdirSync(join(big, "resume-files")).map((f) => sha(readFileSync(join(big, "resume-files", f))));
      assert.deepEqual(hashes.sort(), [Buffer.from("%PDF-1.7 one"), ...files].map(sha).sort());
      step("20 MB of resumes arrive complete");

      // Damage one stored file. The download must fail, not look complete.
      await sql("update public.resume_files set data = '\\x00' where version_id = $1", [last]);
      await open(ann, "/app/settings");
      const [broken] = await Promise.all([ann.waitForEvent("download"), ann.getByRole("link", { name: "Download my data" }).click()]);
      assert.notEqual(await broken.failure(), null);
      step("when something goes wrong half way, the download fails");

      await ann.setViewportSize({ width: 375, height: 800 });
      for (const [path, name] of [[jobUrl, "job"], ["/app/settings", "settings"]]) {
        await open(ann, path);
        assert(await ann.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${path} does not scroll sideways on a phone`);
        await shot(ann, `job-applications-phone-${name}`);
      }
      // By keyboard.
      await bob.getByRole("link", { name: "Download my data" }).focus();
      const [byKey] = await Promise.all([bob.waitForEvent("download"), bob.keyboard.press("Enter")]);
      assert.equal(await byKey.failure(), null);
      await open(ann, "/privacy");
      await ann.getByText("You can download everything you recorded").waitFor();
      step("it fits a phone, works by keyboard, and the privacy page mentions it");
    },
    { companies: false, jobSearch: true },
  );
} finally {
  rmSync(dir, { recursive: true });
}
