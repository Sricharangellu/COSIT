// The search field on every page, its panel, the search page, and the menu. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser(
  "Search test",
  async ({ api, base, create, person, shot, signUp, step }) => {
    const { pool } = api;
    const [ann, bob] = [await person(), await person()];
    for (const [page, name] of [[ann, "Ann"], [bob, "Bob"]]) {
      await page.goto(`${base}/signup`);
      await signUp(page, name);
      await page.getByRole("heading", { name: /^Welcome/ }).waitFor();
    }
    await ann.goto(`${base}/onboarding`);
    await create(ann, "My company", "Acme Org");

    /** Adds records as one person has them, in the workspace with this type and owner. */
    const adder = async (email, type) => {
      const { rows: [where] } = await pool.query("select w.id as workspace_id, u.id as user_id from public.workspaces w join auth.users u on u.id = w.created_by where u.email = $1 and w.type = $2", [email, type]);
      return async (table, values) => {
        const row = { ...where, ...values };
        const keys = Object.keys(row);
        return (await pool.query(`insert into public.${table} (${keys}) values (${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row))).rows[0].id;
      };
    };
    const add = await adder("ann@test.invalid", "personal");
    const apex = await add("companies", { name: "Apex Staffing", kind: "vendor", location: "Dallas, TX" });
    const bank = await add("companies", { name: "Big Bank", kind: "client" });
    const rita = await add("contacts", { full_name: "Rita Example", company_id: apex, email: "rita@apex.invalid", phone: "(555) 010-1234" });
    const job = await add("jobs", { title: "Senior Power BI Developer", end_client_id: bank, reference_id: "REQ-7781", description: "Works with Snowflake every day", source_url: "https://jobs.test/a_b/9" });
    await add("jobs", { title: `100% "remote" C++ job_x` });
    await add("jobs", { title: "1000 remotely held jobs" });
    const sent = await add("submissions", { job_id: job, vendor_id: apex, recruiter_id: rita, status: "interviewing", submitted_at: new Date(), notes: "They want a zebra example" });
    for (let i = 1; i <= 60; i++) await add("jobs", { title: `Tester number ${i}` });
    for (let i = 1; i <= 7; i++) await add("companies", { name: `Gamma Vendor ${i}`, kind: "vendor" });
    await add("companies", { name: "Gamma Client", kind: "client" });
    // The same words where Ann must not find them: another person's records, and those of her own organization.
    for (const [email, type, mark] of [["bob@test.invalid", "personal", "Bob"], ["ann@test.invalid", "organization", "Org"]]) {
      const addOther = await adder(email, type);
      const vendor = await addOther("companies", { name: `Apex Staffing of ${mark}`, kind: "vendor" });
      await addOther("contacts", { full_name: `Rita of ${mark}`, company_id: vendor, email: "rita@apex.invalid", phone: "555 010 1234" });
      const theirs = await addOther("jobs", { title: `Senior Power BI Developer of ${mark}`, reference_id: "REQ-7781", description: `Only${mark}` });
      if (type === "personal") await addOther("submissions", { job_id: theirs, vendor_id: vendor, notes: "zebra" });
    }

    const field = ann.getByRole("searchbox", { name: "Search everything" });
    const header = ann.locator("header", { has: field });
    const rows = header.locator("li a");
    const heading = (name) => header.getByRole("heading", { name, exact: true });
    const open = async (path, page = ann) => {
      await page.goto(base + path);
      await page.locator("main h1").first().waitFor();
      await page.waitForFunction(() => Object.keys(document.querySelector('nav[aria-label="Main"]') ?? {}).some((k) => k.startsWith("__react")));
    };
    const type = async (words) => {
      await field.fill("");
      await field.pressSequentially(words, { delay: 5 });
    };
    /** Searches in the panel and gives the first lines of the results. */
    const found = async (words) => {
      await type(words);
      await header.getByRole("status").filter({ hasText: /^(\d+ results?|No results)$/ }).waitFor({ state: "attached" });
      return rows.evaluateAll((all) => all.map((a) => a.firstElementChild.textContent));
    };
    const actions = [];
    ann.on("request", (r) => r.headers()["next-action"] && actions.push(r));

    const pages = ["/app", "/app/jobs", "/app/jobs/new", `/app/jobs/${job}`, "/app/pipeline", "/app/companies", `/app/companies/${apex}`, "/app/contacts", `/app/contacts/${rita}`, "/app/contacts/suggestions", "/app/tasks", "/app/settings"];
    for (const path of pages) {
      await open(path);
      assert.equal(await field.count(), 1, path);
      await field.waitFor();
    }
    step("the search field is on every page");

    for (const [words, title, href, where] of [
      ["rita@apex.invalid", "Rita Example", `/app/contacts/${rita}`, "Found in the email address"],
      ["555.010.1234", "Rita Example", `/app/contacts/${rita}`, "Found in the phone number"],
      ["555-0101234", "Rita Example", `/app/contacts/${rita}`, "Found in the phone number"],
      ["req-7781", "Senior Power BI Developer", `/app/jobs/${job}`, "Found in the reference ID"],
      ["snowflake", "Senior Power BI Developer", `/app/jobs/${job}`, "Found in the description"],
      ["jobs.test/a_b", "Senior Power BI Developer", `/app/jobs/${job}`, "Found in a link"],
      ["zebra", "Senior Power BI Developer", `/app/submissions/${sent}`, "Found in the notes"],
      ["interview", "Senior Power BI Developer", `/app/submissions/${sent}`, "Interview"],
    ]) {
      assert.deepEqual(await found(words), [title], words);
      assert.equal(await rows.first().getAttribute("href"), href, words);
      assert((await rows.first().innerText()).includes(where), `${words}: ${await rows.first().innerText()}`);
    }
    step("an email, a phone number with other separators, a reference ID, a link, a description, a note and a status each find their record");

    assert.deepEqual(await found("rita"), ["Senior Power BI Developer", "Rita Example"], "a submission by its recruiter, and the contact");
    assert.deepEqual(await header.getByRole("heading").allTextContents(), ["Submissions (1)", "Recruiters and contacts (1)"]);
    assert.deepEqual(await found("power bi"), ["Senior Power BI Developer", "Senior Power BI Developer"]);
    assert.deepEqual(await rows.first().locator("mark").allTextContents(), ["Power", "BI", "Bi"], "also inside Big Bank");
    for (const secret of ["OnlyBob", "OnlyOrg", "Apex Staffing of", "Rita of"]) {
      assert.deepEqual(await found(secret), []);
      assert.equal(await header.getByText("Nothing matches").count(), 1);
    }
    await bob.goto(`${base}/app/search?q=power`);
    await bob.getByRole("heading", { name: "Jobs (1)" }).waitFor();
    assert.deepEqual(await bob.locator("main li a").evaluateAll((all) => all.map((a) => a.firstElementChild.textContent)), ["Senior Power BI Developer of Bob", "Senior Power BI Developer of Bob"]);
    step("another person's records and those of an organization never appear, and no count shows them");

    for (const words of ["100%", '"remote"', "C++", "job_x"]) assert.deepEqual(await found(words), [`100% "remote" C++ job_x`], words);
    for (const words of ["%%", "__", "**", "rita*", "rita%", `"rita"`, "p_wer", "\\\\", "(),.", "')--"]) assert.deepEqual(await found(words), [], words);
    step("%, _, *, quotes and brackets are plain text");

    assert.deepEqual((await found("gamma")).length, 6);
    await heading("Vendors (7)").waitFor();
    await heading("Companies (1)").waitFor();
    assert.match(await rows.last().innerText(), /Gamma Client\s+End client/);
    await shot(ann, "search-1-panel");
    step("vendors stand apart from other companies, each with a count and at most five rows");

    // Keyboard only.
    await open("/app/tasks");
    const focused = () => ann.evaluate(() => document.activeElement.id || document.activeElement.textContent);
    for (const key of ["Control+k", "Meta+k"]) {
      await ann.locator("main").focus();
      await ann.keyboard.press(key);
      assert.equal(await focused(), "search-everything", key);
    }
    await found("gamma");
    await ann.keyboard.press("ArrowUp");
    assert.equal(await focused(), "search-everything", "Up in the field stays there");
    await ann.keyboard.press("ArrowDown");
    assert.match(await focused(), /^Gamma Vendor/);
    for (let i = 0; i < 5; i++) await ann.keyboard.press("ArrowDown");
    assert.equal(await focused(), "All 7 vendors");
    await ann.keyboard.press("ArrowDown");
    await ann.keyboard.press("ArrowDown");
    assert.match(await focused(), /^Gamma Client/, "it stops at the last one");
    for (let i = 0; i < 7; i++) await ann.keyboard.press("ArrowUp");
    assert.equal(await focused(), "search-everything", "Up from the first returns to the field");
    await ann.keyboard.press("ArrowDown");
    await ann.keyboard.press("Escape");
    assert.equal(await rows.count(), 0, "Escape closes the panel");
    assert.equal(await focused(), "search-everything");
    assert.equal(await field.inputValue(), "gamma", "and keeps the text");
    await ann.keyboard.press("ArrowDown");
    await rows.first().waitFor();
    await ann.locator("main").focus();
    await rows.first().waitFor({ state: "detached" });
    for (const [words, path, name] of [["snowflake", `/app/jobs/${job}`, "Senior Power BI Developer"], ["apex dallas", `/app/companies/${apex}`, "Apex Staffing"], ["5550101234", `/app/contacts/${rita}`, "Rita Example"]]) {
      await ann.keyboard.press("Control+k");
      await found(words);
      await ann.keyboard.press("ArrowDown");
      await ann.keyboard.press("Enter");
      await ann.waitForURL(base + path);
      await ann.getByRole("heading", { level: 1, name }).waitFor();
      assert.equal(await field.inputValue(), "", "the field is empty on the page that was opened");
      assert.equal(await rows.count(), 0);
    }
    await found("zebra");
    await ann.keyboard.press("Tab");
    await ann.keyboard.press("Enter");
    await ann.waitForURL(`${base}/app/submissions/${sent}`);
    step("with the keyboard alone: shortcut, arrows, Escape, Tab, and Enter opens the right record");

    // Clicking works too: the panel must not close under the click.
    await open("/app");
    await found("big bank");
    await rows.last().click();
    await ann.waitForURL(`${base}/app/companies/${bank}`);

    // Every address the browser asked for, until Enter.
    const asked = [];
    const note = (r) => asked.push(r.url());
    ann.on("request", note);
    api.calls.length = 0;
    await open("/app/tasks");
    actions.length = 0;
    await field.pressSequentially("r");
    await header.getByText("Type at least 2 characters.").waitFor();
    await ann.waitForTimeout(400);
    assert.equal(actions.length, 0, "one character asks nothing");
    await field.pressSequentially("ita", { delay: 40 });
    await rows.first().waitFor();
    assert.equal(actions.length, 1, "one question for a word typed at once");
    for (const url of [...asked, ...api.calls]) assert.doesNotMatch(url, /rita/i, "the typed words are in no address");
    ann.off("request", note);
    step("the panel asks from two characters, once per pause, and never puts the words into an address");

    // Slow answers: whatever the field says, no result for another text stands below it.
    let wait = 1200;
    const slow = async (route) => {
      if (!route.request().headers()["next-action"]) return route.fallback();
      const now = wait;
      wait = 50;
      await new Promise((r) => setTimeout(r, now));
      await route.continue().catch(() => {}); // the page has moved on
    };
    await ann.route("**/*", slow);
    await ann.evaluate(() => {
      window.seen = [];
      const look = () => {
        const input = document.getElementById("search-everything");
        for (const a of input?.closest("header")?.querySelectorAll("li a") ?? []) window.seen.push([input.value, a.innerText]);
      };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
      document.addEventListener("input", () => setTimeout(look));
    });
    await type("Tester");
    await header.getByText("Searching…").first().waitFor();
    await header.getByRole("status").filter({ hasText: "Searching…" }).waitFor({ state: "attached" });
    await type("Gamma");
    await heading("Vendors (7)").waitFor();
    for (const words of ["Big", "Apex", "Snowflake"]) {
      wait = 400;
      await type(words);
      await ann.waitForTimeout(270); // just asked
    }
    await rows.filter({ hasText: "Found in the description" }).waitFor();
    await ann.waitForTimeout(600);
    const seen = await ann.evaluate(() => window.seen);
    assert(seen.some(([text]) => text === "Gamma"), "the check looked at results");
    for (const [text, result] of seen) assert(text === "Snowflake" ? /description/.test(result) : result.includes(text), `below "${text}" stood: ${result}`);
    step("a slow answer to an older text is never shown");

    // Opening a page while an answer is under way.
    wait = 1500;
    await type("Gamma");
    await ann.waitForTimeout(350);
    await ann.evaluate(() => document.querySelector('aside a[href="/app/jobs"]').click());
    await ann.waitForURL(`${base}/app/jobs`);
    await heading("Vendors (7)").waitFor();
    await ann.unroute("**/*", slow);
    step("a search goes on when another page opens meanwhile");

    const refuse = (call) => call.includes("/rpc/search_all");
    const alert = header.getByRole("alert");
    for (const break_ of [() => api.refuse(refuse), () => api.authDown(503)]) {
      break_();
      await type("Rita");
      await alert.filter({ hasText: "Search did not work. Try again." }).waitFor();
      assert.equal(await header.getByText("Nothing matches").count(), 0);
      api.refuse(null);
      api.authDown(null);
      await alert.getByRole("button", { name: "Try again" }).click();
      await rows.first().waitFor();
      assert.equal(await focused(), "search-everything");
    }
    const { rows: errors } = await pool.query("select place, code from public.app_errors order by happened_at");
    assert.deepEqual(errors[0], { place: "personal records", code: "57014" });
    assert.doesNotMatch(JSON.stringify(errors), /rita/i);
    await ann.context().setOffline(true);
    await type("Apex");
    await alert.filter({ hasText: "You are offline. Search needs a connection." }).waitFor();
    assert.equal(await header.getByText(/Nothing matches|did not work/).count(), 0);
    await ann.keyboard.press("Enter");
    await ann.waitForTimeout(300);
    assert.equal(ann.url(), `${base}/app/jobs`, "Enter does not leave the page");
    await shot(ann, "search-2-offline");
    await ann.context().setOffline(false);
    await alert.getByRole("button", { name: "Try again" }).click();
    await rows.first().waitFor();
    await found("qqqq");
    await header.getByText('Nothing matches "qqqq".').waitFor();
    assert.equal(await alert.count(), 0);
    await shot(ann, "search-3-nothing");
    step("a failed search, no connection and nothing found each say so, and are never mixed up");

    // The page with all results.
    await type("tester");
    await ann.keyboard.press("Enter");
    await ann.waitForURL(`${base}/app/search?q=tester`);
    const main = ann.locator("main");
    await main.getByRole("heading", { name: "Jobs (60)" }).waitFor();
    assert.equal(await field.count(), 1, "one field, not two");
    assert.equal(await field.inputValue(), "tester");
    assert.equal(await main.locator("li").count(), 20);
    await ann.getByRole("link", { name: "Show more jobs" }).focus();
    await ann.keyboard.press("Enter");
    await main.getByText("These are the first 50 of 60. Add a word to find the others.").waitFor();
    assert.equal(await main.locator("li").count(), 50);
    await ann.waitForTimeout(300);
    assert.equal(await focused(), "jobs-21", "the focus is on the first new row");
    await field.fill("gamma");
    await ann.keyboard.press("Enter");
    await main.getByRole("heading", { name: "Vendors (7)" }).waitFor();
    assert.equal(await main.getByRole("link", { name: "Companies (1)" }).getAttribute("href"), "#companies");
    await shot(ann, "search-4-page");
    await ann.goBack();
    await main.getByRole("heading", { name: "Jobs (60)" }).waitFor();
    assert.equal(await field.inputValue(), "tester", "the field follows Back");
    await ann.locator("main").focus();
    await ann.keyboard.press("Control+k");
    assert.equal(await focused(), "search-everything");
    await field.fill("x");
    await ann.keyboard.press("Enter");
    await main.getByText("Type at least 2 characters.").waitFor();
    await field.fill("<b>qq&#</b>");
    await ann.keyboard.press("Enter");
    await main.getByText('Nothing matches "<b>qq&#</b>".').waitFor();
    api.refuse(refuse);
    await field.fill("gamma");
    await ann.keyboard.press("Enter");
    await main.getByText("Search did not work. Try again.").waitFor();
    assert.equal(await main.getByText("Nothing matches").count(), 0);
    assert.equal(await field.inputValue(), "gamma");
    api.refuse(null);
    await main.getByRole("button", { name: "Try again" }).click();
    await main.getByRole("heading", { name: "Vendors (7)" }).waitFor();
    for (const bad of ["?q=a&q=b", "?q=%00%00", "?q=gamma&more=x", `?q=${"y".repeat(300)}`]) {
      await ann.goto(`${base}/app/search${bad}`);
      await main.getByRole("heading", { level: 1, name: "Search" }).waitFor();
      await ann.waitForLoadState();
      assert.equal(await main.getByText("did not work").count(), 0, bad);
    }
    step("the search page: more results, Back, one character, nothing found, a failure and strange addresses");

    // Without scripts.
    const plain = await person({ javaScriptEnabled: false, storageState: await ann.context().storageState() });
    await plain.goto(`${base}/app/search`);
    await plain.getByRole("searchbox").fill("gamma");
    await plain.keyboard.press("Enter");
    await plain.waitForURL(`${base}/app/search?q=gamma`);
    await plain.getByRole("heading", { name: "Vendors (7)" }).waitFor();
    assert.equal(await plain.getByText("Searching…").isVisible(), false);
    await shot(plain, "search-5-no-scripts");
    step("the search page works without scripts");

    // A phone.
    await ann.setViewportSize({ width: 320, height: 640 });
    const sideways = () => ann.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    for (const path of [...pages, "/app/search?q=gamma", `/app/search?q=${"wwwwwwwwww".repeat(10)}`]) {
      await open(path);
      assert.equal(await sideways(), 0, `${path} scrolls sideways at 320 px`);
      const [top, second] = [await ann.locator("[data-sticky-top]").boundingBox(), await ann.locator('nav[aria-label="Main"]:visible').boundingBox()];
      assert(top.height <= 58 && second.height <= 60, `${path}: two rows, ${top.height} and ${second.height} px`);
    }
    await open("/app/companies");
    await ann.getByRole("link", { name: "Search", exact: true }).click();
    await ann.waitForURL(`${base}/app/search`);
    await field.waitFor();
    assert.equal(await focused(), "search-everything", "ready to type");
    await open("/app/companies");
    await ann.keyboard.press("Control+k");
    await ann.waitForURL(`${base}/app/search`);
    await shot(ann, "search-6-phone");
    await field.waitFor();
    await ann.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    const wide = await ann.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => `${e.tagName} ${e.className} ${Math.round(e.getBoundingClientRect().right)}`));
    assert.deepEqual([await sideways(), wide], [0, []], "nor with text of twice the size");
    await shot(ann, "search-8-large-text");
    step("on a phone, Search opens the page with the field ready, and nothing scrolls sideways at 320 px");

    const menu = ann.locator("summary", { hasText: "Menu" });
    await open("/app/companies");
    assert.equal(await menu.innerText(), "Menu: Vendors");
    await menu.focus();
    await ann.keyboard.press("Enter");
    const inside = ann.getByRole("navigation", { name: "More pages" });
    assert.deepEqual(await inside.getByRole("link").allTextContents(), ["Vendors", "Recruiters", "Tasks", "Settings", "Workspaces"]);
    for (const link of await inside.getByRole("link").all()) assert((await link.boundingBox()).height >= 44);
    await shot(ann, "search-7-menu");
    await ann.keyboard.press("Escape");
    await inside.waitFor({ state: "hidden" });
    assert.equal(await focused(), "Menu: Vendors");
    await menu.click();
    await inside.getByRole("link", { name: "Tasks" }).click();
    await ann.waitForURL(`${base}/app/tasks`);
    await inside.waitFor({ state: "hidden" });
    assert.equal(await focused(), "Menu: Tasks", "the focus is back on Menu");
    await menu.click();
    await ann.mouse.click(160, 630);
    await inside.waitFor({ state: "hidden" });
    await plain.setViewportSize({ width: 320, height: 640 });
    await plain.goto(`${base}/app/tasks`);
    await plain.locator("summary", { hasText: "Menu" }).click();
    await plain.getByRole("link", { name: "Settings" }).click();
    await plain.waitForURL(`${base}/app/settings`);
    step("the menu: open, Escape, choose, tap beside it, and without scripts");

    // The focus is never under the row that stays in view.
    for (const path of ["/app/companies", `/app/jobs/${job}`, "/app/search?q=tester"]) {
      await open(path);
      for (const key of ["Tab", "Shift+Tab"]) {
        await ann.evaluate((down) => {
          document.activeElement.blur();
          scrollTo(0, down ? 0 : document.body.scrollHeight);
        }, key === "Tab");
        if (key === "Shift+Tab") await ann.locator("main").getByRole("link").or(ann.locator("main").getByRole("button")).last().focus();
        for (let i = 0; i < 45; i++) {
          await ann.keyboard.press(key);
          const hidden = await ann.evaluate(() => {
            const at = document.activeElement;
            const row = document.querySelector("[data-sticky-top]");
            if (at === document.body || row.contains(at) || getComputedStyle(at).position === "fixed") return null;
            const box = at.getBoundingClientRect();
            return box.top < row.getBoundingClientRect().bottom - 1 && box.height < 400 ? `${at.outerHTML.slice(0, 200)} at ${box.top}` : null;
          });
          assert.equal(hidden, null, `${path}, ${key}: under the top row`);
        }
      }
    }
    step("the focus is never under the top row of a phone");

    await ann.setViewportSize({ width: 1200, height: 900 });
    for (const path of ["/app/companies", "/app/jobs"]) {
      await open(path);
      await ann.evaluate(() => document.activeElement.blur());
      await ann.keyboard.press("Tab");
      assert.equal(await focused(), "Skip to content", "the first stop of the page");
      await ann.keyboard.press("Enter");
      await ann.keyboard.press("Tab");
      assert(await ann.evaluate(() => document.querySelector("main").contains(document.activeElement)), "one press after it is in the content");
    }
    const current = () => ann.locator('aside [aria-current="page"]').allTextContents();
    for (const [path, name] of [[`/app/jobs/${job}`, ["Jobs"]], ["/app/companies", ["Vendors"]], ["/app/search?q=gamma", []]]) {
      await open(path);
      assert.deepEqual(await current(), name, path);
    }
    for (const link of await ann.locator("aside nav a").all()) assert.equal((await ann.request.get(base + (await link.getAttribute("href")))).status(), 200, "every entry leads to a page");
    step("Skip to content, the marked entry, and no entry leads nowhere");
  },
  { migrations: "all" },
);
