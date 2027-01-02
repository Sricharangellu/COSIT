// The pipeline board, moving a submission from every place that offers it, and the dashboard. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

const MOVES = ["new", "vendor_contacted", "rtr_pending", "rtr_signed", "submitted", "screening", "interview", "offer", "hired", "rejected", "withdrawn"];
const LABEL = {
  new: "New opportunity", vendor_contacted: "Vendor contacted", rtr_pending: "RTR pending", rtr_signed: "RTR signed", submitted: "Submitted", screening: "Submitted: screening", interview: "Interview",
  offer: "Offer", hired: "Hired", rejected: "Rejected", withdrawn: "Withdrawn",
};
const COLUMNS = MOVES.filter((m) => m !== "screening");
const SENT = "2026-01-02T18:00:00Z";
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** One walk that takes every way from one of `all` to another exactly once. */
function everyWay(all) {
  const left = new Map(all.map((a) => [a, all.filter((b) => b !== a)]));
  const [stack, walk] = [[all[0]], []];
  while (stack.length) {
    const next = left.get(stack.at(-1)).pop();
    if (next) stack.push(next);
    else walk.push(stack.pop());
  }
  return walk.reverse();
}

await runInBrowser(
  "Board test",
  async ({ api, base, person, shot, signUp, step }) => {
    const sql = async (text, values) => (await api.pool.query(text, values)).rows;
    const zone = { timezoneId: "America/Chicago" };
    const [ann, bob] = [await person(zone), await person(zone)];
    for (const [page, name] of [[ann, "Ann"], [bob, "Bob"]]) {
      await page.goto(`${base}/signup`);
      await signUp(page, name);
      await page.getByRole("heading", { name: /^Welcome/ }).waitFor();
    }
    const [mine] = await sql("select w.id as workspace_id, u.id as user_id from public.workspaces w join auth.users u on u.id = w.created_by where u.email = 'ann@test.invalid' and w.type = 'personal'");
    const insert = async (table, values) => {
      const row = { ...mine, ...values };
      const keys = Object.keys(row);
      return (await sql(`insert into public.${table} (${keys}) values (${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row)))[0].id;
    };
    const saved = async (id) => (await sql("select status, rtr, rtr_expires_on::text, contacted_at, submitted_at, confirmed_on::text, pipeline_stage, notes, next_step, rate from public.submissions where id = $1", [id]))[0];
    const until = async (test, what) => {
      for (let i = 0; !(await test()); i++) {
        assert(i < 100, `within 10 seconds: ${what}`);
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    const [apex, best] = [await insert("companies", { name: "Apex", kind: "vendor" }), await insert("companies", { name: "Best", kind: "vendor" })];
    const acme = await insert("companies", { name: "Acme", kind: "client" });
    const rita = await insert("contacts", { full_name: "Rita Example", company_id: apex });
    const newJob = (title) => insert("jobs", { title, end_client_id: acme });
    /** A submission of its own job. */
    const add = async (title, values = {}) => insert("submissions", { job_id: await newJob(title), vendor_id: apex, ...values });

    const open = async (page, path) => {
      await page.goto(base + path);
      await page.locator("main h1").first().waitFor();
      await page.waitForFunction(() => Object.keys(document.querySelector('nav[aria-label="Main"]') ?? {}).some((k) => k.startsWith("__react")));
    };
    const column = (name, page = ann) => page.locator(`section[data-column="${name}"]`);
    const card = (title, page = ann) => page.locator("section[data-column] li", { has: page.getByRole("link", { name: title, exact: true }) });
    const total = async (name, page = ann) => Number((await column(name, page).locator("h2 span").textContent()).replace(",", ""));
    const select = (within) => within.getByRole("combobox", { name: /^Move to/ });
    const move = (within) => within.getByRole("button", { name: "Move", exact: true });
    const question = (within) => within.getByRole("group", { name: /^Move to .+\?$/ });
    const says = (page = ann) => page.getByRole("status").filter({ hasText: /moved to|Nothing was saved/ });
    const inColumn = (title, name, page = ann) => column(name, page).locator("li", { has: page.getByRole("link", { name: title, exact: true }) }).waitFor({ state: "attached" });
    const events = async (id, kind) => (await sql("select count(*)::int as n from public.job_events where submission_id = $1 and kind = $2", [id, kind]))[0].n;

    await open(ann, "/app/pipeline");
    await ann.getByText("No submissions yet").waitFor();
    step("an empty board says what belongs there");

    // Every way from one of the eleven to another, for real: the database works out the stage.
    const walker = await add("Walker", { recruiter_id: rita, notes: "Keep me", rate: 65 });
    await open(ann, `/app/submissions/${walker}`);
    const main = ann.locator("main");
    const walk = everyWay(MOVES);
    assert.equal(walk.length, 111);
    let before = await saved(walker);
    for (const [i, to] of walk.slice(1).entries()) {
      const from = walk[i];
      await select(main).selectOption(to);
      await move(main).click();
      const asks =
        ["hired", "rejected", "withdrawn"].includes(to) || ["rejected", "withdrawn"].includes(from) ||
        (MOVES.indexOf(to) >= 4 && !before.submitted_at) || (MOVES.indexOf(to) < 4 && before.submitted_at) || (from === "rtr_signed" && MOVES.indexOf(to) < 3);
      if (asks) {
        await question(main).waitFor();
        assert.equal((await saved(walker)).pipeline_stage, before.pipeline_stage, "nothing is saved before the answer");
        await move(question(main)).click();
      }
      await main.getByRole("status").filter({ hasText: `Walker moved to ${LABEL[to]}.` }).waitFor();
      const now = await saved(walker);
      assert.deepEqual([now.pipeline_stage, now.status === "screening"], [to === "screening" ? "submitted" : to, to === "screening"], `${from} to ${to}`);
      if (MOVES.indexOf(to) < 4) assert.deepEqual([now.submitted_at, now.confirmed_on], [null, null], `${from} to ${to}`);
      else if (before.submitted_at) assert.equal(now.submitted_at.getTime(), before.submitted_at.getTime(), `${from} to ${to}`);
      assert.deepEqual([now.notes, now.next_step, Number(now.rate)], ["Keep me", null, 65]);
      before = now;
    }
    step("from each of the eleven to each other one: asked where it matters, and the database works out the same stage");

    // What a move leads to, and what it says.
    await select(main).selectOption("rtr_signed");
    await move(main).click();
    if (await question(main).isVisible().catch(() => false)) await move(question(main)).click();
    await main.getByRole("link", { name: "Add when your RTR expires" }).click();
    assert.equal(await ann.evaluate(() => document.activeElement.getAttribute("name")), "rtr_expires_on");
    await ann.keyboard.press("Escape");
    step("after RTR signed it leads to the end of the RTR");

    await sql("delete from public.submissions where id = $1 and submitted_at is null", [walker]);
    const [old] = [await add("Old one", { status: "prospect", contacted_at: SENT })];
    await add("Pending", { rtr: "pending", contacted_at: SENT });
    const signed = await add("Signed", { rtr: "signed", rtr_expires_on: day(3), contacted_at: SENT, recruiter_id: rita, rate: 65, next_step: "Send the resume", follow_up_on: day(-3) });
    const sent = await add("Sent", { status: "submitted", submitted_at: SENT, rtr: "signed" });
    await add("Screened", { status: "screening", submitted_at: SENT, rtr: "signed" });
    await add("Interviewed", { status: "interviewing", submitted_at: SENT, rtr: "signed" });
    await add("Offered", { status: "offer", submitted_at: SENT, rtr: "signed" });
    await add("Hired one", { status: "accepted", submitted_at: SENT });
    await add("Rejected one", { status: "rejected", submitted_at: SENT });
    await add("Withdrawn one", { status: "withdrawn" });
    const fresh = await add("Fresh");
    await open(ann, "/app/pipeline");
    assert.deepEqual(await ann.locator("section[data-column] h2").evaluateAll((all) => all.map((h) => h.firstChild.textContent)), COLUMNS.map((c) => LABEL[c]));
    assert.deepEqual(await Promise.all(COLUMNS.map((c) => total(c))), [1, 1, 1, 1, 2, 1, 1, 1, 1, 1]);
    await card("Screened").getByText("Screening", { exact: true }).waitFor();
    await inColumn("Screened", "submitted");
    for (const name of ["hired", "rejected", "withdrawn"]) assert.equal(await column(name).getByRole("listitem").first().isVisible(), false, `${name} is folded`);
    await column("rejected").getByRole("button", { name: "Show Rejected" }).click();
    await card("Rejected one").waitFor();
    const facts = await card("Signed").innerText();
    for (const words of ["Acme", "via Apex · Rita Example", "$65.00/hr", "Next: Send the resume", "Follow-up overdue since", "RTR expires in"]) assert(facts.includes(words), `the card says ${words}: ${facts}`);
    const fits = () => ann.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    assert(await fits(), "the board scrolls sideways, not the page");
    await shot(ann, "board-1");
    step("ten columns in order with true counts, screening inside Submitted, and what a card says");

    // The keyboard alone.
    api.calls.length = 0;
    await select(card("Fresh")).focus();
    // Letters choose in a list that stays closed, on every system. On a Mac the arrows open it.
    await ann.keyboard.type("RTR s");
    assert.equal(await select(card("Fresh")).inputValue(), "rtr_signed");
    await ann.waitForTimeout(300);
    assert.deepEqual(api.calls.filter((c) => c.startsWith("PATCH")), [], "choosing in the list saves nothing");
    await ann.keyboard.press("Tab");
    await ann.keyboard.press("Enter");
    await inColumn("Fresh", "rtr_signed");
    await says().filter({ hasText: /^Fresh moved to RTR signed\. RTR is now Signed\. First contact: / }).waitFor({ state: "attached" });
    await until(() => ann.evaluate(() => document.activeElement.closest("li")?.getAttribute("aria-label") === "Fresh via Apex, RTR signed"), "the menu of the moved card has the focus");
    assert.equal(await card("Fresh").getByRole("link", { name: "Add when your RTR expires" }).getAttribute("href"), `/app/submissions/${fresh}#${fresh}-rtr_expires_on`);
    await card("Fresh").getByRole("link", { name: "Add when your RTR expires" }).click();
    await until(() => ann.evaluate(() => document.activeElement?.getAttribute("name") === "rtr_expires_on"), "the field is open and has the focus");
    step("with the keyboard alone: choosing saves nothing, Move saves, says it, keeps the focus, and leads to the date");

    // Chosen before the scripts of the page are there.
    let release;
    const loaded = new Promise((r) => (release = r));
    await ann.route(/\/_next\/static\/.*\.js/, async (route) => (await loaded, route.continue()));
    await ann.goto(`${base}/app/pipeline`, { waitUntil: "commit" });
    await select(card("Pending")).selectOption("vendor_contacted");
    release();
    await move(card("Pending")).click();
    await inColumn("Pending", "vendor_contacted");
    await ann.unroute(/\/_next\/static\/.*\.js/);
    // The next one, chosen before the page shows the last one. The answer to the first is held back.
    let answer;
    const held = new Promise((r) => (answer = r));
    await ann.route(/\/app\/pipeline/, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await select(card("Pending")).selectOption("rtr_signed");
    await move(card("Pending")).click();
    await until(async () => (await sql("select rtr from public.submissions s join public.jobs j on j.id = s.job_id where j.title = 'Pending'"))[0].rtr === "signed", "the first one is saved");
    assert.equal(await select(card("Pending")).isDisabled(), true, "nothing can be chosen that the page would forget");
    answer();
    await select(card("Pending")).selectOption("rtr_pending");
    await move(card("Pending")).click();
    await question(card("Pending")).waitFor();
    await move(question(card("Pending"))).click();
    await inColumn("Pending", "rtr_pending");
    await ann.unroute(/\/app\/pipeline/);
    step("a status chosen while the page is still loading or saving is not lost");

    // A question with the keyboard, its Cancel, and the date sent.
    await open(ann, "/app/pipeline");
    await select(card("Fresh")).selectOption("submitted");
    await move(card("Fresh")).focus();
    await ann.keyboard.press("Enter");
    await question(card("Fresh")).getByText("This records that Apex sent you to Acme. After that it cannot be deleted, only withdrawn.").waitFor();
    assert.equal(await ann.evaluate(() => document.activeElement.textContent), "Move to Submitted?");
    await shot(ann, "board-2-question");
    await question(card("Fresh")).getByRole("button", { name: "Cancel" }).click();
    assert.equal(await select(card("Fresh")).inputValue(), "rtr_signed");
    assert.equal((await saved(fresh)).status, "prospect");
    await select(card("Fresh")).selectOption("submitted");
    await move(card("Fresh")).click();
    const sentOn = question(card("Fresh")).getByLabel("Date sent");
    await sentOn.fill(day(30));
    await move(question(card("Fresh"))).click();
    await question(card("Fresh")).getByText("The date sent cannot be in the future").waitFor();
    assert.equal(await sentOn.inputValue(), day(30), "what was typed stays");
    await sentOn.fill(day(-5));
    await move(question(card("Fresh"))).dblclick();
    await inColumn("Fresh", "submitted");
    assert.equal((await saved(fresh)).submitted_at.toISOString().slice(0, 10), day(-5));
    assert.equal(await events(fresh, "status"), 2, "added, and moved once, also after a double click");
    step("an important move asks on the card, Cancel changes nothing, and the date sent can be chosen");

    // With a mouse.
    const dragCard = async (from, to) => {
      // Both in view first: scrolling with the button down would take hold of something else.
      await column(to).locator("h2").scrollIntoViewIfNeeded();
      await from.getByRole("link").first().scrollIntoViewIfNeeded();
      const [a, b] = [await from.boundingBox(), await column(to).locator("h2").boundingBox()];
      await ann.mouse.move(a.x + a.width / 2, a.y + 6);
      await ann.mouse.down();
      await ann.mouse.move(b.x + 40, b.y + 60, { steps: 8 });
      await ann.mouse.move(b.x + 42, b.y + 62);
      await ann.mouse.up();
    };
    const drag = (title, to) => dragCard(card(title), to);
    await drag("Fresh", "interview");
    await inColumn("Fresh", "interview");
    await until(async () => (await saved(fresh)).status === "interviewing", "saved");
    assert.equal(await events(fresh, "status"), 3);
    await card("Fresh").getByRole("link", { name: "Add the time of the interview" }).waitFor();
    // Dragged by mistake: back with the menu, to the column it was dragged from.
    await select(card("Fresh")).selectOption("submitted");
    await move(card("Fresh")).click();
    await inColumn("Fresh", "submitted");
    await card("Fresh").waitFor({ state: "visible" });
    assert.equal(await ann.getByText("Saving…").count(), 0);
    await drag("Fresh", "interview");
    await inColumn("Fresh", "interview");
    await until(async () => (await saved(fresh)).status === "interviewing", "saved again");
    assert.equal(await events(fresh, "status"), 5);
    await drag("Fresh", "rtr_signed");
    await question(card("Fresh")).getByText(/^This removes the date sent \(.*Use it only to correct a mistake\.$/).waitFor();
    await inColumn("Fresh", "interview");
    assert.equal((await saved(fresh)).status, "interviewing");
    await question(card("Fresh")).getByRole("button", { name: "Cancel" }).click();
    await drag("Fresh", "interview");
    await drag("Fresh", "rejected");
    await question(card("Fresh")).getByText("This closes the submission.").waitFor();
    await question(card("Fresh")).getByRole("button", { name: "Cancel" }).click();
    // Let go outside, and Escape in the middle of it.
    const box = await card("Fresh").boundingBox();
    await ann.mouse.move(box.x + 100, box.y + 30);
    await ann.mouse.down();
    const offer = await column("offer").boundingBox();
    await ann.mouse.move(offer.x + 30, offer.y + 60, { steps: 5 });
    await ann.getByText("Move to Offer", { exact: true }).waitFor();
    await ann.mouse.move(600, 20, { steps: 5 });
    await ann.mouse.up();
    await ann.waitForTimeout(300);
    assert.deepEqual([(await saved(fresh)).status, await events(fresh, "status")], ["interviewing", 5]);
    step("dragging saves once, asks the same, and a drop at home or outside changes nothing");

    // Refused by the database, and no connection.
    for (const [how, start, stop, words] of [
      ["refused", () => api.refuse((c) => c.startsWith("PATCH")), () => api.refuse(null), /Nothing was saved\. Please try again\. Reference: [0-9a-f]{8}/],
      ["offline", () => ann.context().setOffline(true), () => ann.context().setOffline(false), /We couldn't reach COSIT/],
    ]) {
      for (const way of ["mouse", "menu"]) {
        await start();
        if (way === "mouse") await drag("Fresh", "offer");
        else {
          await select(card("Fresh")).selectOption("offer");
          await move(card("Fresh")).click();
        }
        await card("Fresh").getByRole("alert").filter({ hasText: words }).waitFor();
        await inColumn("Fresh", "interview");
        assert.equal(await column("offer").getByText("Saving…").count(), 0, how);
        assert.equal((await saved(fresh)).status, "interviewing");
        await stop();
      }
    }
    await shot(ann, "board-3-refused");
    await move(card("Fresh")).click();
    await inColumn("Fresh", "offer");
    step("a move that fails puts the card back and says why, and the same button works afterwards");

    // Two tabs.
    const tab = await ann.context().newPage();
    await open(tab, "/app/pipeline");
    await select(card("Fresh")).selectOption("interview");
    await move(card("Fresh")).click();
    await inColumn("Fresh", "interview");
    await drag("Sent", "interview");
    await inColumn("Sent", "interview");
    for (const [title, to] of [["Fresh", "hired"], ["Sent", "rtr_pending"]]) {
      await select(card(title, tab)).selectOption(to);
      await move(card(title, tab)).click();
      await says(tab).filter({ hasText: "Nothing was saved: the status is now Interview." }).waitFor({ state: "attached" });
      await inColumn(title, "interview", tab);
    }
    assert.deepEqual([(await saved(fresh)).status, (await saved(sent)).status], ["interviewing", "interviewing"]);
    // Both at the same moment: both have read before either saves.
    const lock = await api.pool.connect();
    await lock.query("begin");
    await lock.query("lock table public.submissions in share mode");
    for (const [page, to] of [[ann, "offer"], [tab, "submitted"]]) {
      await select(card("Fresh", page)).selectOption(to);
      await move(card("Fresh", page)).click();
    }
    await until(async () => (await sql("select count(*)::int as n from pg_locks where not granted and relation = 'public.submissions'::regclass"))[0].n === 2, "both are saving");
    await lock.query("commit");
    lock.release();
    const refused = (page) => says(page).filter({ hasText: /Nothing was saved: the status is now (Offer|Submitted)\./ }).count();
    await until(async () => (await refused(ann)) + (await refused(tab)) === 1, "one is saved and the other is told");
    const winner = (await saved(fresh)).pipeline_stage;
    for (const page of [ann, tab]) await inColumn("Fresh", winner, page);
    await tab.close();
    step("two tabs: the second one is told where the card is, and shows it there");

    // The questions about other submissions of the job.
    const shared = await newJob("Shared job");
    await insert("submissions", { job_id: shared, vendor_id: best, status: "submitted", submitted_at: SENT, rtr: "signed" });
    const second = await insert("submissions", { job_id: shared, vendor_id: apex, rtr: "signed" });
    const closed = await insert("submissions", { job_id: shared, vendor_id: apex, status: "withdrawn" });
    await open(ann, "/app/pipeline");
    const own = ann.locator(`#card-${second}`);
    await dragCard(own, "submitted");
    await question(own).getByText("Already sent by Best. Many clients reject candidates who arrive twice.").waitFor();
    assert.equal((await saved(second)).status, "prospect");
    await question(own).getByRole("button", { name: "Move anyway" }).click();
    await until(async () => (await saved(second)).status === "submitted", "saved");
    await column("submitted").locator(`#card-${second}`).getByText("Sent by 2 vendors").waitFor();
    await column("withdrawn").getByRole("button", { name: "Show Withdrawn" }).click();
    const again = ann.locator(`#card-${closed}`);
    await select(again).selectOption("offer");
    await move(again).click();
    await again.getByRole("group", { name: "Possible duplicate submission" }).waitFor();
    assert.equal(await again.getByRole("button", { name: /anyway/ }).count(), 0);
    await again.getByRole("button", { name: "Cancel" }).click();
    assert.equal((await saved(closed)).status, "withdrawn");
    const exception = await insert("submissions", { job_id: shared, vendor_id: apex, duplicate_of: second, duplicate_reason: "Another team" });
    await open(ann, "/app/pipeline");
    await ann.locator(`#card-${exception}`).getByText("Exception: 3rd submission").waitFor();
    step("the board asks about another vendor, never goes round the one-active rule, and marks an exception");

    // A direct application has no RTR.
    await insert("submissions", { job_id: await newJob("Direct"), status: "prospect" });
    await open(ann, "/app/pipeline");
    assert.deepEqual(await select(card("Direct")).locator("option").allInnerTexts(), MOVES.filter((m) => !["vendor_contacted", "rtr_pending", "rtr_signed"].includes(m)).map((m) => LABEL[m]));
    await drag("Direct", "rtr_pending");
    await card("Direct").getByRole("alert").filter({ hasText: "Nothing was saved. This is a direct application" }).waitFor();
    step("a direct application is not offered the RTR statuses, and dropping it there says why");

    // The same filters as the table.
    const counted = async (path) => {
      await open(ann, path);
      return ann.locator("#list-count").innerText();
    };
    for (const query of ["view=all", "view=active", "view=interview", "view=rtr-pending", "view=rejected", "view=all&stage=in:screening", "view=all&stage=in:screening,offer", "view=all&stage=out:screening", `view=all&vendor=in:${apex}&rtr=in:signed`, "view=all&q=sent", "view=all&stage=in:offer,submitted&rate=min:65"]) {
      const table = await counted(`/app/submissions?${query}`);
      const board = await counted(`/app/pipeline?${query}`);
      assert.equal(board, table, query);
      const shown = await ann.locator("section[data-column]").evaluateAll((all) => all.reduce((n, c) => n + Number(c.querySelector("h2 span").textContent.replace(",", "")), 0));
      assert.equal(shown, Number(table.split(" ")[0].replace(",", "")), `${query}: the columns add up`);
    }
    await open(ann, "/app/pipeline?view=all&stage=in:interview,rejected&sort=title");
    assert.deepEqual(await ann.locator("section[data-column]").evaluateAll((all) => all.map((c) => c.dataset.column)), ["interview", "rejected"]);
    await card("Rejected one").waitFor(); // not folded: it was asked for
    const address = ann.url();
    await card("Rejected one").getByRole("link", { name: "Rejected one" }).click();
    await ann.getByRole("link", { name: "← Pipeline" }).click();
    await ann.waitForURL(address);
    await ann.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Table" }).click();
    await ann.waitForURL(/\/app\/submissions\?/);
    assert.equal(new URL(ann.url()).searchParams.get("stage"), "in:interview,rejected");
    await ann.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Board" }).click();
    await ann.waitForURL(/\/app\/pipeline\?/);
    await ann.getByRole("button", { name: /^Remove filter: Status/ }).click();
    await until(async () => (await ann.locator("section[data-column]").count()) === 10, "all columns are back");
    assert.equal(await counted("/app/pipeline?view=all&stage=in:hired&title=has:nothing"), `0 of ${(await sql("select count(*)::int as n from public.submissions"))[0].n} submissions`);
    await ann.getByText("No submission matches these filters").waitFor();
    step("table and board share the address, the filters, the views and the count");

    // The other places with the menu.
    await open(ann, "/app/submissions?view=all&q=offered");
    const opener = ann.locator("table").getByRole("button", { name: "Move Offered via Apex" });
    assert(await fits(), "the table scrolls sideways, not the page");
    await opener.click();
    const dialog = ann.getByRole("dialog", { name: "Move Offered via Apex" });
    await dialog.waitFor();
    await ann.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await ann.evaluate(() => document.activeElement.getAttribute("aria-label")), "Move Offered via Apex");
    await opener.click();
    await select(dialog).selectOption("hired");
    await move(dialog).click();
    await question(dialog).getByText("This closes your search for this job.").waitFor();
    await shot(ann, "board-4-dialog");
    await move(question(dialog)).click();
    await ann.getByRole("status").filter({ hasText: "Offered moved to Hired." }).waitFor();
    await ann.locator("table").getByText("Hired", { exact: true }).waitFor();
    assert.equal(await dialog.count(), 0);
    const [{ id: pendingJob }] = await sql("select id from public.jobs where title = 'Pending'");
    await open(ann, `/app/jobs/${pendingJob}`);
    await select(ann.locator("main")).selectOption("vendor_contacted");
    await move(ann.locator("main")).click();
    await ann.getByText("Pending moved to Vendor contacted. RTR is now Not requested.").waitFor();
    await ann.locator("main").getByText("Vendor contacted", { exact: true }).first().waitFor();
    step("the same menu works from the table, in a dialog, and on the page of the job");

    // Phones.
    for (const width of [390, 320]) {
      await ann.setViewportSize({ width, height: 800 });
      for (const path of ["/app/pipeline?view=all", "/app", "/app/submissions?view=all", `/app/submissions/${signed}`, `/app/jobs/${shared}`]) {
        await open(ann, path);
        assert(await fits(), `${path} fits ${width}`);
        await shot(ann, `board-5-${width}${path.replace(/[?].*|[0-9a-f-]{36}/g, "").replaceAll("/", "-")}`);
      }
    }
    await open(ann, "/app/pipeline?view=all&column=rtr_signed");
    assert.equal(await ann.locator("section[data-column]:visible").count(), 1);
    await ann.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: `Vendor contacted (${await total("vendor_contacted")})` });
    await card("Pending").waitFor();
    assert.equal(new URL(ann.url()).searchParams.get("column"), "vendor_contacted");
    await select(card("Pending")).selectOption("rtr_pending");
    await move(card("Pending")).click();
    await says().filter({ hasText: "Pending moved to RTR pending." }).waitFor();
    await card("Pending").waitFor({ state: "hidden" });
    await shot(ann, "board-6-phone-moved");
    await ann.getByRole("button", { name: "Show RTR pending" }).click();
    await card("Pending").waitFor();
    await ann.setViewportSize({ width: 1200, height: 900 });
    step("a phone shows one status at a time, moves without dragging and leads to the card; nothing scrolls sideways at 320 px");

    // Many.
    await sql("with j as (insert into public.jobs (workspace_id, user_id, title) select $1, $2, 'Bulk ' || n from generate_series(1, 1100) n returning id) insert into public.submissions (workspace_id, user_id, job_id, vendor_id, status, follow_up_on) select $1, $2, id, $3, 'prospect', current_date - 5 from j", [mine.workspace_id, mine.user_id, apex]);
    await sql("insert into public.interviews (workspace_id, user_id, submission_id, starts_at, kind) select $1, $2, id, now() + interval '2 days', 'video' from public.submissions where status = 'interviewing'", [mine.workspace_id, mine.user_id]);
    const started = Date.now();
    await open(ann, "/app/pipeline?view=all");
    console.log(`     the board with ${(await sql("select count(*)::int as n from public.submissions"))[0].n} submissions: ${Date.now() - started} ms`);
    const many = await total("new");
    assert(many >= 1100);
    assert.equal(await column("new").locator("ul > li[id^=card]").count(), 25);
    await column("new").getByRole("link", { name: `Show all ${many.toLocaleString("en-US")} in the table` }).click();
    await ann.waitForURL(/\/app\/submissions\?.*stage=in:new/);
    await ann.locator("#list-count").filter({ hasText: `${many.toLocaleString("en-US")} of` }).waitFor();
    step("a column shows 25 of more than 1,000, says how many there are and leads to the rest");

    for (const [label, unit] of [["Total jobs", "jobs"], ["Active submissions"], ["RTR pending"], ["RTR expiring in 30 days"], ["Submission follow-ups overdue"], ...COLUMNS.map((c) => [LABEL[c], "stage"])]) {
      await open(ann, "/app");
      const box = ann.getByRole("list", { name: unit === "stage" ? "Submissions by status" : "Your numbers" }).locator("li", { has: ann.getByText(label, { exact: true }) });
      const value = await box.locator("span", { hasText: /^[\d,]+$/ }).innerText();
      if (label === "Active submissions") await shot(ann, "board-7-dashboard");
      await box.getByRole("link").click();
      await ann.waitForURL(/\/app\/(jobs|submissions)\?/);
      const count = await ann.locator("#list-count").innerText();
      assert.equal(count.split(" ")[0], value, `${label}: ${count}`);
    }
    // An overdue task counts too, and leads back to what it is about.
    const tile = ann.getByRole("list", { name: "Your numbers" }).getByRole("link", { name: /^Tasks overdue/ });
    const lateBefore = Number((await sql("select count(*)::int as n from public.tasks where completed_at is null and due_at < now() - interval '1 day'"))[0].n);
    const [about] = await sql("select id, job_id from public.submissions where vendor_id = $1 order by id limit 1", [apex]);
    await insert("tasks", { title: "Call about the late task", submission_id: about.id, due_at: new Date(Date.now() - 2 * 86_400_000) });
    await insert("tasks", { title: "Not late", due_at: new Date(Date.now() + 2 * 86_400_000) });
    await insert("tasks", { title: "Late but done", due_at: new Date(Date.now() - 2 * 86_400_000), completed_at: new Date() });
    await open(ann, "/app");
    assert.match(await tile.innerText(), new RegExp(`\\b${lateBefore + 1}$`));
    await tile.click();
    await ann.waitForURL(/\/app\/tasks#overdue$/);
    const late = ann.locator("#overdue li").filter({ hasText: "Call about the late task" });
    await late.getByRole("link", { name: /via Apex/ }).click();
    await ann.waitForURL((url) => url.pathname === `/app/submissions/${about.id}`);
    await ann.getByRole("link", { name: "Tasks" }).first().waitFor();
    await insert("contacts", { full_name: "Archived Recruiter", company_id: apex, archived_at: new Date() });
    await open(ann, "/app");
    await ann.locator("main").getByRole("link", { name: "Rita Example" }).waitFor();
    assert.equal(await ann.getByText("Archived Recruiter").count(), 0, "nobody is asked to call an archived contact");
    const [{ n: interviews }] = await sql("select count(*)::int as n from public.interviews where status = 'scheduled'");
    await ann.getByRole("heading", { name: `Upcoming interviews (${interviews})` }).waitFor();
    step("every number of the dashboard is the count of the list it opens, also beyond 1,000");

    for (const [path, call] of [["/app", "GET /rest/v1/interviews"], ["/app", "HEAD /rest/v1/submission_list"], ["/app", "GET /rest/v1/submissions"], ["/app/pipeline", "GET /rest/v1/submission_list"], ["/app/pipeline", "GET /rest/v1/saved_views"]]) {
      api.refuse((c) => c.startsWith(call));
      await ann.goto(base + path);
      await ann.getByText(/Something went wrong|COSIT had a problem|couldn't load/i).first().waitFor();
      assert.equal(await ann.getByText(/No submissions yet|None scheduled|No submission matches/).count(), 0, `${path}: ${call}`);
    }
    api.refuse(null);
    step("a read that fails is an error, never an empty board or a zero");

    // Another person, also with a changed form.
    const [his] = await sql("select w.id as workspace_id, u.id as user_id from public.workspaces w join auth.users u on u.id = w.created_by where u.email = 'bob@test.invalid' and w.type = 'personal'");
    const [{ id: hisJob }] = await sql("insert into public.jobs (workspace_id, user_id, title) values ($1, $2, 'His') returning id", [his.workspace_id, his.user_id]);
    await sql("insert into public.submissions (workspace_id, user_id, job_id) values ($1, $2, $3)", [his.workspace_id, his.user_id, hisJob]);
    await open(bob, "/app/pipeline");
    assert.equal(await bob.locator("#list-count").innerText(), "1 submission");
    await select(card("His", bob)).selectOption("rejected");
    const untouched = await saved(old);
    await card("His", bob).locator('input[name="id"]').evaluate((input, id) => (input.value = id), old);
    await move(card("His", bob)).click();
    await card("His", bob).getByRole("alert").filter({ hasText: "That no longer exists." }).waitFor();
    assert.deepEqual(await saved(old), untouched);
    step("another person sees none of it and cannot move a card with its id");
  },
  { companies: false },
);
