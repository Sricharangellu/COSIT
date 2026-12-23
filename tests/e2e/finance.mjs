// From approved hours to a paid invoice, commission and split, and who may see money. How to run: see harness.mjs.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

await runInBrowser("Finance test", async ({ api, base, create, invite, person, shot, signUp, step }) => {
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  const heading = (page, name) => page.getByRole("heading", { name, exact: true }).waitFor();
  const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
  const fill = async (page, fields) => {
    for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value);
  };

  const ann = await person();
  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.waitForURL(/\/app$/);
  await ann.goto(`${base}/onboarding`);
  const acme = await create(ann, "My company", "Acme Staffing");
  const ws = acme.split("/").at(-1);
  const join = async (name, role) => {
    await ann.goto(`${acme}/team`);
    const link = await invite(ann, `${name.toLowerCase()}@test.invalid`, role);
    const page = await person();
    page.on("dialog", (d) => d.accept());
    await page.goto(link);
    await page.getByRole("link", { name: "Create a free account" }).click();
    await page.waitForURL(/signup/);
    await signUp(page, name);
    await button(page, "Join workspace").click();
    await page.waitForURL(acme);
    return page;
  };
  const fred = await join("Fred", "Finance");
  const rita = await join("Rita", "Recruiter");
  const mia = await join("Mia", "Member");

  // Two placements, made directly: recruiting.mjs covers how they come about.
  const place = async (name, how) => {
    const one = async (sql, args) => (await db.query(sql, args)).rows[0].id;
    const db = await api.pool.connect();
    try {
      await db.query("set session_replication_role = replica"); // without the recruiting checks
      const client = (await db.query("select id from public.companies where name = 'Big Bank'")).rows[0]?.id ?? (await one("insert into public.companies (workspace_id, name, kind) values ($1, 'Big Bank', 'client') returning id", [ws]));
      const contact = await one("insert into public.contacts (workspace_id, full_name) values ($1, $2) returning id", [ws, name]);
      const candidate = await one("insert into public.candidates (workspace_id, contact_id, arrangement) values ($1, $2, $3) returning id", [ws, contact, how]);
      const job = await one("insert into public.jobs (workspace_id, title, end_client_id) values ($1, 'Java Developer', $2) returning id", [ws, client]);
      const submission = await one("insert into public.submissions (workspace_id, job_id, candidate_id) values ($1, $2, $3) returning id", [ws, job, candidate]);
      return await one("insert into public.placements (workspace_id, submission_id, candidate_id, arrangement, start_date) values ($1, $2, $3, $4, $5) returning id", [ws, submission, candidate, how, day(-60)]);
    } finally {
      await db.query("set session_replication_role = origin");
      db.release();
    }
  };
  const cara = await place("Cara Cole", "c2c");
  const dina = await place("Dina Dow", "direct_hire");
  const finance = `${acme}/finance`;

  await fred.goto(acme);
  await fred.getByRole("link", { name: "Finance", exact: true }).click();
  await fred.getByRole("link", { name: "Hours and rates" }).click();
  await fred.getByRole("link", { name: "Cara Cole, Java Developer" }).click();
  await heading(fred, "Cara Cole, Java Developer");
  await fill(fred, { "First day": day(-20), "Last day": day(-14), "Regular hours": "37.33", "Overtime hours": "2.5" });
  await button(fred, "Add hours").click();
  await fred.getByText("37.33 h + 2.5 h overtime").waitFor();
  const approve = fred.getByRole("button", { name: /^Approve/ });
  await approve.click();
  await fred.getByText("Set the rates of this placement first").waitFor();
  await fill(fred, { "Bill rate": "80.155", "Pay rate": "60.05", "Overtime bill rate": "120.23", "Overtime pay rate": "90.08", "Vendor fee": "1.25", "Payroll burden, % of pay": "7.65", "Commission, % of bill minus pay": "10" });
  await fred.getByLabel("Commission goes to").selectOption({ label: "Rita" });
  await button(fred, "Save rates").click();
  await fred.getByText("Enter rates such as 72.50").waitFor();
  assert.equal(await fred.getByLabel("Pay rate", { exact: true }).inputValue(), "60.05", "nothing typed is lost");
  await fill(fred, { "Bill rate": "80.15" });
  await button(fred, "Save rates").click();
  await fred.getByText("$80.15 bill, $60.05 pay").waitFor();
  await approve.click();
  await fred.getByText("billed $3,292.58, pay $2,466.87").waitFor();
  await shot(fred, "fin-1-placement");
  step("add hours, set rates and approve; the amounts are exact");

  await fred.goto(`${finance}/placements/${dina}`);
  await fill(fred, { Day: day(-10), Amount: "15,000" });
  await button(fred, "Add fee").click();
  await approve.click();
  await fred.getByText("billed $15,000.00").waitFor();
  await fred.goto(`${finance}/hours`);
  await fred.getByRole("checkbox", { name: /Dina Dow/ }).uncheck();
  await shot(fred, "fin-2-hours");
  await fred.getByRole("button", { name: "Create invoice for Big Bank" }).click();
  await heading(fred, "Invoice INV-0001");
  const invoice = fred.url();
  await fred.getByText("37.33 h at $80.15").waitFor();
  await fred.getByRole("row", { name: "Total $3,292.58" }).waitFor();
  step("invoice only the chosen hours");

  await fill(fred, { Amount: "3292.59" });
  await button(fred, "Save payment").click();
  await fred.getByText("That is more than the $3,292.58 still open").waitFor();
  await fill(fred, { Amount: "1000" });
  await button(fred, "Save payment").click();
  await fred.getByText("Part paid").waitFor();
  assert.equal(await fred.getByLabel("Amount", { exact: true }).inputValue(), "2292.58", "the rest is filled in");
  await fred.goto(`${finance}/commissions`);
  await fred.getByText("Client has not paid").waitFor();
  await fred.goto(invoice);
  await button(fred, "Save payment").click();
  await fred.getByText("Paid", { exact: true }).first().waitFor();
  await fred.getByRole("row", { name: "Still open $0.00" }).waitFor();
  await shot(fred, "fin-3-invoice");
  await fred.locator("summary", { hasText: "Cancel" }).click();
  await fill(fred, { Reason: "Wrong client" });
  await fred.getByRole("button", { name: "Confirm cancelling invoice INV-0001" }).click();
  await fred.getByText("This invoice has payments. Record a refund for them first.").waitFor();
  step("part payment, full payment, and no payment above the total");

  await fred.goto(`${finance}/commissions`);
  await fred.getByText("Due now: $82.57").waitFor();
  await button(fred, "Mark as paid").click();
  await fred.getByText("Due now: $0.00").waitFor();
  step("a commission is due once the client has paid");

  await fred.goto(`${finance}/splits`);
  await fill(fred, { Name: "Partner agreement", "First day": day(-60), "Party 1": "Acme", "Share 1, in percent": "90", "Party 2": "Partner", "Share 2, in percent": "9" });
  await button(fred, "Save draft").click();
  await fred.getByText("The shares add up to 99%. They must add up to 100%.").waitFor();
  await fill(fred, { "Share 2, in percent": "10" });
  await button(fred, "Save draft").click();
  await button(fred, "Approve agreement").click();
  await button(fred, "Work out shares").click();
  await fred.getByText("$504.63 shared up to").waitFor();
  await fred.getByText("$454.17").waitFor();
  await fred.getByText("$50.46").waitFor();
  await button(fred, "Approve amounts").click();
  await button(fred, "Approve amounts").waitFor({ state: "detached" });
  await button(fred, "Work out shares").click();
  await fred.getByText("There is nothing new to share up to that day.").waitFor();
  await shot(fred, "fin-4-split");
  step("a 90/10 split of the margin adds up to the cent and never counts twice");

  await fred.goto(`${finance}/expenses`);
  for (const amount of ["99.99", "10"]) {
    await fill(fred, { Amount: amount, Day: day(-5) });
    await button(fred, "Add expense").click();
    await fred.getByRole("listitem").getByText(`$${amount}`).first().waitFor();
  }
  const ten = fred.getByRole("listitem").filter({ hasText: "$10" });
  await ten.locator("summary").click();
  await ten.getByLabel("Reason").fill("Entered twice");
  await ten.getByRole("button").click();
  await fred.getByText("Entered twice").waitFor();
  await fred.goto(`${finance}?from=${day(-60)}&to=${day(0)}`);
  // 3,292.58 + 15,000.00 billed; margin 504.63 + 15,000.00; the cancelled expense does not count
  for (const row of ["Billed for approved work $18,292.58", "Worker pay -$2,466.87", "Payroll burden -$188.72", "Vendor fees -$49.79", "Commissions -$82.57", "Margin $15,504.63", "Expenses -$99.99", "Result before revenue splits $15,404.64"]) await fred.getByRole("row", { name: row, exact: true }).waitFor();
  await shot(fred, "fin-5-overview");
  step("expenses, and an overview that adds up");

  const pages = [finance, invoice, ...[`placements/${cara}`, "hours", "invoices", "commissions", "splits", "expenses"].map((p) => `${finance}/${p}`)];
  const omar = await person();
  await omar.goto(`${base}/signup`);
  await signUp(omar, "Omar");
  await omar.waitForURL(/\/app$/);
  const tables = ["placement_terms", "work_entries", "invoices", "invoice_lines", "payments", "expenses", "split_agreements", "split_shares", "allocations", "allocation_lines", "allocation_items"];
  for (const [name, page] of [["rita", rita], ["mia", mia], ["omar", omar]]) {
    if (page !== omar) {
      await page.goto(acme);
      assert.equal(await page.getByRole("link", { name: "Finance", exact: true }).count(), 0, `${name} has no finance menu`);
    }
    for (const url of pages) {
      await page.goto(url);
      await heading(page, "Page not found");
      assert(!/3,292\.58|80\.15|454\.17/.test(await page.content()), "nothing leaks into the page");
    }
    const { access_token } = await (await fetch("http://localhost:54999/auth/v1/token", { method: "POST", body: JSON.stringify({ email: `${name}@test.invalid`, password: "correct horse 1" }) })).json();
    const call = (path, body) =>
      fetch(`http://localhost:54999/rest/v1/${path}`, { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" } });
    for (const t of tables) assert.deepEqual(await (await call(t)).json(), [], `${name} reads no ${t}`);
    for (const [fn, body] of [["finance_summary", { ws, p_from: day(-60), p_to: day(0) }], ["finance_placements", { ws }], ["record_payment", { p_invoice: invoice.split("/").at(-1), p_amount: -100, p_received: day(0), p_note: "x", p_key: crypto.randomUUID() }]]) {
      const res = await call(`rpc/${fn}`, body);
      assert(res.status >= 400 || !(await res.text()).match(/\d{3}|Cara/), `${name} cannot use ${fn}`);
    }
  }
  assert.equal((await api.pool.query("select count(*)::int n from public.payments")).rows[0].n, 2);
  step("recruiters, members and other companies see no money, even through the data API");

  await ann.goto(`${acme}/settings`);
  for (const t of ["set the rates of Cara Cole, Java Developer", "created invoice INV-0001 to Big Bank for $3,292.58", "recorded a payment of $1,000.00 on INV-0001", "approved sharing $504.63 under Partner agreement"]) await ann.getByText(t).first().waitFor();
  await shot(ann, "fin-6-log");
  await fred.setViewportSize({ width: 390, height: 800 });
  for (const url of pages) {
    await fred.goto(url);
    assert(await fred.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scrolling on a phone: ${url}`);
  }
  await fred.goto(`${finance}/hours`);
  await shot(fred, "fin-7-phone");
  step("the owner sees who did what; pages fit a phone");

  // Refusals that the test asked for; anything else means that a page asked for something that does not exist.
  const unexpected = api.apiErrors.filter((e) => !/Set the rates|more than the|has payments|nothing new to share|do not have access/.test(e));
  assert.deepEqual(unexpected, []);
});
