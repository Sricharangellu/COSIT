// The personal pages on a phone: the menu, the page width, form text and tick boxes. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

// Switch on when the branch fix/records is merged: only then do the dashboard, company and contact page fit a phone.
const RECORDS_MERGED = true;

const PHONES = [{ width: 390, height: 844 }, { width: 360, height: 740 }];
const PUBLIC = ["/", "/login", "/signup", "/forgot-password", "/reset-password", "/privacy", "/terms"];

/** Adds what one person has after a week: ordinary names, nothing extreme. */
async function addData(pool) {
  const { rows: [me] } = await pool.query("select id as workspace_id, created_by as user_id from public.workspaces where type = 'personal'");
  const add = async (table, values) => {
    const row = { ...me, ...values };
    const keys = Object.keys(row);
    const { rows } = await pool.query(`insert into public.${table} (${keys}) values (${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row));
    return rows[0].id;
  };
  const vendor = await add("companies", { name: "Apex Staffing", kind: "vendor", location: "Dallas, TX" });
  const client = await add("companies", { name: "ABC Financial Services", kind: "client" });
  const contact = await add("contacts", { full_name: "Rita Example", company_id: vendor, title: "Technical Recruiter", email: "rita@apex.invalid", phone: "555-0100" });
  const omar = await add("contacts", { full_name: "Omar Example" });
  const job = await add("jobs", { title: "Senior Power BI Developer", end_client_id: client, location: "Remote" });
  await add("submissions", { job_id: job, vendor_id: vendor, recruiter_id: contact, status: "submitted", submitted_at: new Date(), rate: 70, rate_unit: "hourly" });
  const shared = await add("jobs", { title: "Data Engineer", location: "Remote" });
  for (const recruiter_id of [contact, omar]) await add("submissions", { job_id: shared, vendor_id: recruiter_id === contact ? vendor : null, recruiter_id, status: "prospect" });
  await add("tasks", { title: "Follow up with Rita about the Power BI position", due_at: new Date(Date.now() - 864e5), job_id: job });
  await add("tasks", { title: "Send the signed form", completed_at: new Date() });
  return { vendor, contact, omar, job, shared };
}

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Menu items that a person cannot see and tap, first as the page opens and then in the open "Menu", and the height of both rows. */
const menu = async (page) => {
  const look = (name) => page.evaluate((name) => {
    const links = [...document.querySelectorAll(`nav[aria-label="${name}"] a`)].filter((a) => !a.closest("aside"));
    const hidden = links.filter((a) => {
      const r = a.getBoundingClientRect();
      return [r.left + 1, r.right - 1].some((x) => !a.contains(document.elementFromPoint(x, r.top + r.height / 2)));
    });
    return {
      names: links.map((a) => a.innerText),
      hidden: hidden.map((a) => a.innerText),
      current: links.filter((a) => a.ariaCurrent === "page").map((a) => new URL(a.href).pathname),
      marked: links.filter((a) => getComputedStyle(a).backgroundColor !== "rgba(0, 0, 0, 0)").map((a) => new URL(a.href).pathname),
    };
  }, name);
  const row = await look("Main");
  const height = await page.evaluate(() => document.querySelector("[data-sticky-top]").offsetHeight + document.querySelector('nav[aria-label="Main"]').offsetHeight);
  const button = page.locator("summary", { hasText: "Menu" });
  await button.click();
  const inside = await look("More pages");
  const says = await button.innerText();
  await button.click();
  return { row: row.names, says, height, ...Object.fromEntries(["names", "hidden", "current", "marked"].map((k) => [k, [...row[k], ...inside[k]]])) };
};

/** Contrast of a color with the white behind it. */
const contrast = (locator, property, pseudo) => locator.evaluate((el, [property, pseudo]) => {
  const canvas = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
  canvas.fillStyle = "#fff";
  canvas.fillRect(0, 0, 1, 1);
  canvas.fillStyle = getComputedStyle(el, pseudo)[property];
  canvas.fillRect(0, 0, 1, 1);
  const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}, [property, pseudo]);

const fieldSizes = (page) => page.evaluate(() =>
  [...document.querySelectorAll("input:not([type=hidden],[type=checkbox],[type=radio],[type=file]), select, textarea")].map((e) => parseFloat(getComputedStyle(e).fontSize)));

for (const jobSearch of [false, true]) {
  const mode = jobSearch ? "job search on" : "job search off";
  await runInBrowser(
    `Phone test, ${mode}`,
    async ({ api, base, person, shot, signUp, step }) => {
      const ann = await person();
      const open = async (path) => {
        await ann.goto(base + path);
        await ann.locator("h1").first().waitFor();
      };
      const problems = [];
      const passed = (name) => {
        assert.deepEqual(problems, [], name);
        step(`${name} (${mode})`);
      };

      for (const size of PHONES) {
        await ann.setViewportSize(size);
        for (const path of PUBLIC) {
          await open(path);
          if (await sideways(ann)) problems.push(`${path} at ${size.width}: ${await sideways(ann)} px too wide`);
        }
      }
      passed("the public pages do not scroll sideways");

      await ann.goto(`${base}/signup`);
      await signUp(ann, "Ann");
      await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
      const { vendor, contact, omar, job, shared } = await addData(api.pool);

      const main = ["/app", "/app/submissions", "/app/pipeline", "/app/jobs", "/app/companies", "/app/contacts", "/app/tasks", "/app/settings", ...(jobSearch ? ["/app/today", "/app/resumes"] : [])];
      for (const size of PHONES) {
        await ann.setViewportSize(size);
        for (const path of main) {
          await open(path);
          const m = await menu(ann);
          const at = `${path} at ${size.width}`;
          if (m.names.length !== main.length) problems.push(`${at}: ${m.names.length} menu items`);
          if (["Home", "Jobs", "Submissions", "Pipeline"].some((name) => !m.row.includes(name))) problems.push(`${at}: always visible are only ${m.row}`);
          if (/: /.test(m.says) === ["/app", "/app/jobs", "/app/submissions", "/app/pipeline"].includes(path)) problems.push(`${at}: the button says ${m.says}`);
          if (m.hidden.length) problems.push(`${at}: cannot see ${m.hidden.join(", ")}`);
          if (`${m.current}` !== path || `${m.marked}` !== path) problems.push(`${at}: marked ${m.marked}, current ${m.current}`);
          if (m.height > 116) problems.push(`${at}: the menu area is ${m.height} px high`);
          await shot(ann, `phone-${jobSearch ? "js-" : ""}${path.slice(1).replace("/", "-")}-${size.width}`);
        }
      }
      passed("every menu item is visible and the current one is marked");

      const fits = async (paths) => {
        for (const size of PHONES) {
          await ann.setViewportSize(size);
          for (const path of paths) {
            await open(path);
            if (await sideways(ann)) problems.push(`${path} at ${size.width}: ${await sideways(ann)} px too wide`);
          }
        }
      };
      await fits(["/app/pipeline", "/app/jobs", "/app/jobs/new", "/app/jobs/new?by=hand", `/app/jobs/${job}`, "/app/tasks", "/app/settings", ...(jobSearch ? ["/app/today", "/app/resumes"] : [])]);
      passed("pipeline, jobs, tasks and profile do not scroll sideways");

      await ann.setViewportSize(PHONES[0]);
      for (const path of ["/app/tasks", "/app/contacts", "/app/companies", "/app/pipeline", `/app/jobs/${job}`]) {
        await open(path);
        const small = (await fieldSizes(ann)).filter((s) => s < 16);
        if (small.length) problems.push(`${path}: ${small.length} fields with text of ${small[0]} px`);
      }
      passed("form text is large enough that an iPhone does not zoom in");

      await open("/app/tasks");
      const open1 = ann.getByRole("button", { name: /Rita.*" done$/ });
      const done = ann.getByRole("button", { name: /signed form" not done$/ });
      for (const tick of [open1, done]) {
        const box = await tick.boundingBox();
        if (box.width < 44 || box.height < 44) problems.push(`tick target ${box.width} by ${box.height}`);
      }
      const checks = [
        ["placeholder", await contrast(ann.getByLabel("New follow-up"), "color", "::placeholder"), 4.5],
        ["finished task", await contrast(ann.getByText("Send the signed form", { exact: true }), "color"), 4.5],
        ["tick box", await contrast(open1.locator("css=span"), "borderTopColor"), 3],
      ];
      await open("/app/contacts");
      checks.push(["search placeholder", await contrast(ann.getByLabel("Search contacts"), "color", "::placeholder"), 4.5]);
      for (const [what, ratio, least] of checks) if (ratio < least) problems.push(`${what}: contrast ${ratio.toFixed(2)}, needs ${least}`);
      passed("example text, finished tasks and tick boxes are easy to see and tap");

      await open("/app/tasks");
      // Just outside the drawn box, inside the larger target.
      await open1.click({ position: { x: 3, y: 3 } });
      await ann.getByRole("button", { name: /Rita.*" not done$/ }).waitFor();
      passed("a tap beside the tick box finishes the task");

      const log = ann.locator("form").filter({ has: ann.getByRole("button", { name: "Log it" }) });
      const type = log.getByLabel("Type");
      const chosen = () => log.getByLabel("With (optional)").evaluate((e) => e.selectedOptions[0].text);
      const nobody = "Nobody in particular";
      const save = async (summary) => {
        await log.getByLabel("What happened").fill(summary);
        await log.getByRole("button", { name: "Log it" }).click();
        await ann.getByText("Logged.").waitFor();
        const entry = ann.getByRole("listitem").filter({ hasText: summary });
        await entry.waitFor();
        const { rows } = await api.pool.query("select contact_id from public.activities where summary = $1", [summary]);
        return { shown: await entry.innerText(), contact: rows[0].contact_id };
      };
      for (const [i, path] of [`/app/jobs/${job}`, `/app/companies/${vendor}`].entries()) {
        await api.pool.query("update public.contacts set last_contacted_at = null");
        await open(path);
        assert.equal(await chosen(), nobody, `${path}: a note is about nobody at first`);
        const note = await save(`Read the posting ${i}`);
        assert.equal(note.contact, null, `${path}: a note is not tied to the recruiter`);
        assert.doesNotMatch(note.shown, /with /, `${path}: a note without a person names nobody`);

        await type.selectOption("call");
        assert.equal(await chosen(), "Rita Example", `${path}: a call is with the recruiter`);
        const call = await save(`Spoke about the rate ${i}`);
        assert.equal(call.contact, contact);
        assert.match(call.shown, /with Rita Example/, `${path}: the entry names the person`);
        const { rows } = await api.pool.query("select full_name from public.contacts where last_contacted_at is not null");
        assert.deepEqual(rows, [{ full_name: "Rita Example" }], `a call on ${path} counts for the recruiter only`);

        assert.equal(await chosen(), nobody, `${path}: after saving, the form is a new note`);
        await type.selectOption("email");
        assert.equal(await chosen(), "Rita Example", `${path}: the recruiter is offered again after saving`);
        await type.selectOption("note");
        assert.equal(await chosen(), nobody, `${path}: back to a note, back to nobody`);
      }
      await shot(ann, `phone-${jobSearch ? "js-" : ""}log-390`);
      passed("a call on a job or company page counts for the recruiter and names them, a note does not");

      await open(`/app/jobs/${job}`);
      await log.getByLabel("With (optional)").selectOption({ label: "Omar Example" });
      for (const kind of ["call", "note", "meeting"]) {
        await type.selectOption(kind);
        assert.equal(await chosen(), "Omar Example", `the person's own choice stays with ${kind}`);
      }
      await log.getByRole("button", { name: "Log it" }).click();
      await log.locator("[data-field-error]").waitFor();
      assert.equal(await chosen(), "Omar Example", "it stays after a failed save");
      assert.equal((await save("Met at the fair")).contact, omar);
      await type.selectOption("call");
      await log.getByLabel("With (optional)").selectOption({ label: nobody });
      await type.selectOption("email");
      assert.equal(await chosen(), nobody, "choosing nobody stays too");

      // On a slow phone, people use the form before the scripts have started.
      let release;
      const released = new Promise((r) => (release = r));
      const scripts = /\/_next\/static\/.*\.js/;
      await ann.route(scripts, async (route) => {
        await released;
        await route.continue();
      });
      await ann.goto(`${base}/app/jobs/${job}`, { waitUntil: "commit" });
      await log.getByLabel("With (optional)").selectOption({ label: "Omar Example" });
      await type.selectOption("call");
      const started = () => type.evaluate((e) => Object.keys(e).some((k) => k.startsWith("__react")));
      assert.equal(await started(), false, "the scripts are held back");
      release();
      for (let i = 0; !(await started()); i++) {
        assert(i < 50, "the scripts did not start in 10 seconds");
        await ann.waitForTimeout(200);
      }
      await ann.waitForTimeout(500);
      assert.equal(await chosen(), "Omar Example", "a choice made before the scripts start stays");
      await type.selectOption("email");
      assert.equal(await chosen(), "Omar Example", "and it stays when the type changes afterwards");
      await ann.unroute(scripts);

      await open(`/app/jobs/${shared}`);
      await type.selectOption("call");
      assert.equal(await chosen(), nobody, "two recruiters: COSIT does not guess");
      await open(`/app/contacts/${contact}`);
      await ann.getByText("Spoke about the rate 0").waitFor();
      assert.equal(await ann.getByText("with Rita Example").count(), 0, "their own page does not repeat the name");
      assert.equal(await log.getByLabel("With (optional)").count(), 0);
      passed("a choice the person made stays, and with two recruiters nobody is chosen");

      if (!RECORDS_MERGED) return console.log("skip  dashboard, company and contact page: waiting for fix/records");
      await fits(["/app", "/app/companies", `/app/companies/${vendor}`, "/app/contacts", `/app/contacts/${contact}`]);
      passed("dashboard, company and contact pages do not scroll sideways");
    },
    { companies: false, jobSearch },
  );
  // The next round uses the same port.
  for (let i = 0; await fetch("http://localhost:3111").then(() => true, () => false); i++) {
    assert(i < 50, "the app did not stop in 10 seconds");
    await new Promise((r) => setTimeout(r, 200));
  }
}
