// LOCAL TESTING ONLY. Stands in for a Supabase project: the real PostgREST (Supabase's data API) over a local Postgres
// with the real migrations, and a small imitation of the sign-in service that confirms emails at once.
import { spawn } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

const b64 = (v) => Buffer.from(v).toString("base64url");

/** Ends a program that a test started, and waits until it is gone, so that its port is free again. */
export async function end(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const gone = once(child, "exit");
  child.kill();
  const force = setTimeout(() => child.kill("SIGKILL"), 5000);
  await gone;
  clearTimeout(force);
}

/** Needs the PostgREST program: set POSTGREST to its path, or have it on the PATH. */
export async function startFakeSupabase(port, database) {
  const secret = randomBytes(32).toString("hex");
  const pool = new pg.Pool({ database });
  // PostgREST listens on a file, not on a port, which another program could be using.
  const folder = await mkdtemp(join(tmpdir(), "cosit-"));
  const socketPath = join(folder, "rest");
  const rest = spawn(process.env.POSTGREST ?? "postgrest", [], {
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      ...process.env,
      PGDATABASE: database,
      PGRST_DB_URI: "postgresql://",
      PGRST_DB_SCHEMAS: "public",
      PGRST_DB_EXTRA_SEARCH_PATH: "public,extensions", // as on Supabase
      PGRST_DB_ANON_ROLE: "anon",
      PGRST_DB_MAX_ROWS: "1000", // Supabase's default
      PGRST_JWT_SECRET: secret,
      PGRST_SERVER_UNIX_SOCKET: socketPath,
    },
  });
  let log = "";
  rest.stderr.on("data", (d) => (log += d));
  let failed;
  rest.on("error", (e) => (failed = e));
  const closeRest = async () => {
    await end(rest);
    await pool.end();
    await rm(folder, { recursive: true, force: true });
  };
  const answers = () =>
    new Promise((resolve) => {
      const ask = request({ socketPath, path: "/roles", timeout: 2000 }, (r) => resolve(r.resume().statusCode < 500));
      ask.on("timeout", () => ask.destroy()).on("error", () => resolve(false)).end();
    });
  try {
    for (let i = 0; !(await answers()); i++) {
      if (failed || rest.exitCode !== null) throw new Error(`PostgREST did not start: ${failed?.message ?? log}`);
      if (i > 60) throw new Error(`PostgREST did not answer: ${log}`);
      await new Promise((r) => setTimeout(r, 250));
    }
  } catch (e) {
    await closeRest();
    throw e;
  }

  const passwords = new Map();
  const ended = new Set(); // sessions that were logged out
  const sessionsOf = new Map();
  const resetLinks = new Map();
  const emails = []; // password reset links, oldest first
  const renewed = []; // whose session was renewed, oldest first
  const sign = (data) => createHmac("sha256", secret).update(data).digest("base64url");
  const userOf = (u) => ({ id: u.id, email: u.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
  const fromLink = new Set(); // sessions opened by an emailed link: these may set a password without the current one
  const renewals = new Map(); // refresh token -> who it is for, and when it was used
  const now = () => Math.floor(Date.now() / 1000);
  // As on Supabase: the token says how and when the person signed in, and renewing it keeps that time.
  const session = async (u, { seconds = 3600, session_id = randomUUID(), amr = [{ method: "password", timestamp: now() }] } = {}) => {
    await pool.query("insert into auth.sessions (id, user_id) values ($1, $2) on conflict do nothing", [session_id, u.id]);
    const exp = now() + seconds;
    sessionsOf.set(u.id, [...(sessionsOf.get(u.id) ?? []), session_id]);
    const refresh_token = randomUUID();
    renewals.set(refresh_token, { user: u, session_id, amr });
    const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ sub: u.id, email: u.email, exp, session_id, aal: "aal1", amr, role: "authenticated" }))}`;
    return { access_token: `${body}.${sign(body)}`, token_type: "bearer", expires_in: seconds, expires_at: exp, refresh_token, user: userOf(u) };
  };
  const caller = (req) => {
    const [head, payload, signature] = (req.headers.authorization ?? "").replace("Bearer ", "").split(".");
    if (!signature || signature !== sign(`${head}.${payload}`)) return null;
    const who = JSON.parse(Buffer.from(payload, "base64url").toString());
    return ended.has(who.session_id) || who.exp <= now() ? null : who;
  };

  /** Opening an emailed link uses it up and redirects, with the session after the #. */
  async function openLink(url) {
    const link = resetLinks.get(url.searchParams.get("token"));
    resetLinks.delete(url.searchParams.get("token"));
    const target = new URL(url.searchParams.get("redirect_to"));
    if (!link || link.expired) target.hash = "error=access_denied&error_code=otp_expired";
    // A link asked for with PKCE brings a code that only the asking browser can use. The app should not ask for one.
    else if (link.pkce) target.searchParams.set("code", randomUUID());
    else {
      const { access_token, refresh_token } = await session(link.user, { amr: [{ method: "otp", timestamp: now() }] });
      fromLink.add(sessionsOf.get(link.user.id).at(-1));
      target.hash = String(new URLSearchParams({ access_token, refresh_token, token_type: "bearer", type: "recovery" }));
    }
    return target.href;
  }

  async function auth(path, who, body, method, query) {
    if (path === "health") return [200, { name: "GoTrue" }];
    if (path === "user") {
      const { rows } = await pool.query("select id, email from auth.users where id = $1", [who?.sub]);
      if (rows[0] && method === "PUT") {
        // As with "Require current password" on. Other sessions stay, so that the app has to end them itself.
        if (!fromLink.has(who.session_id) && passwords.get(rows[0].email) !== body.current_password) return [400, { code: "current_password_invalid", msg: "refused" }];
        if (passwords.get(rows[0].email) === body.password) return [422, { code: "same_password", msg: "same" }];
        passwords.set(rows[0].email, body.password);
      }
      if (who && !rows[0]) return [403, { code: "user_not_found", msg: "User from sub claim in JWT does not exist" }];
      return rows[0] ? [200, userOf(rows[0])] : [401, { code: "no_session", msg: "no session" }];
    }
    if (path === "logout") {
      const scope = query.get("scope");
      for (const id of (who && sessionsOf.get(who.sub)) ?? []) if (scope === "global" || (scope === "others") !== (id === who.session_id)) ended.add(id);
      await pool.query("delete from auth.sessions where id = any ($1)", [[...ended]]);
      return [204];
    }
    if (path === "token" && query.get("grant_type") === "refresh_token") {
      const renewal = renewals.get(body.refresh_token);
      // As on Supabase: a token works once, and again for 10 seconds, because pages load side by side.
      if (!renewal || ended.has(renewal.session_id) || renewal.used < now() - 10) return [400, { code: "refresh_token_not_found", msg: "Invalid Refresh Token" }];
      if (!(await pool.query("select 1 from auth.users where id = $1", [renewal.user.id])).rowCount) return [400, { code: "refresh_token_not_found", msg: "Invalid Refresh Token" }];
      renewal.used ??= now();
      renewed.push(renewal.user.email);
      return [200, await session(renewal.user, { session_id: renewal.session_id, amr: renewal.amr })];
    }
    const email = String(body.email).toLowerCase();
    if (path === "recover") {
      const { rows } = await pool.query("select id, email from auth.users where email = $1", [email]);
      if (rows[0]) {
        const token = randomUUID();
        resetLinks.set(token, { user: rows[0], pkce: Boolean(body.code_challenge) });
        const redirectTo = encodeURIComponent(query.get("redirect_to"));
        emails.push(`http://localhost:${port}/auth/v1/verify?token=${token}&type=recovery&redirect_to=${redirectTo}`);
      }
      return [200, {}];
    }
    if (path === "signup") {
      const { rows } = await pool.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1, $2, now()) returning id, email", [email, body.data ?? {}]);
      passwords.set(email, body.password);
      // As on the live site, where an address must be confirmed first: no session yet.
      return [200, email.startsWith("unconfirmed") ? userOf(rows[0]) : await session(rows[0])];
    }
    if (path === "token") {
      const { rows } = await pool.query("select id, email from auth.users where email = $1", [email]);
      if (rows[0] && passwords.get(email) === body.password) return [200, await session(rows[0])];
      return [400, { code: "invalid_credentials", msg: "Invalid login credentials" }];
    }
    return [404, {}];
  }

  const apiErrors = [];
  const calls = []; // "GET /rest/v1/contacts?..." for every database call
  let refuse = null;
  let authDown = null;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/rest/v1/")) {
      const call = `${req.method} ${req.url}`;
      calls.push(call);
      if (refuse?.(call)) {
        res.writeHead(500, { "content-type": "application/json" });
        return res.end(JSON.stringify({ code: "57014", message: "refused by the test" }));
      }
      const headers = { ...req.headers };
      // Supabase treats the public key as "not signed in"; it is not a token here.
      if (!caller(req)) delete headers.authorization;
      const target = request({ socketPath, method: req.method, path: req.url.replace("/rest/v1", ""), headers }, (r) => {
        if (r.statusCode >= 400) {
          let text = "";
          r.on("data", (d) => (text += d)).on("end", () => apiErrors.push(`${req.method} ${url.pathname} ${r.statusCode} ${text}`));
        }
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      target.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
      return req.pipe(target);
    }
    const authHeaders = { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" };
    if (authDown) {
      res.writeHead(authDown, authHeaders);
      return res.end(JSON.stringify({ code: authDown === 429 ? "over_request_rate_limit" : "unexpected_failure", msg: "refused by the test" }));
    }
    if (url.pathname === "/auth/v1/verify") return res.writeHead(303, { location: await openLink(url) }).end();
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let status = 500;
    let out;
    try {
      [status, out] = await auth(url.pathname.replace("/auth/v1/", ""), caller(req), raw ? JSON.parse(raw) : {}, req.method, url.searchParams);
    } catch (e) {
      out = { code: e.code, message: e.message };
    }
    res.writeHead(status, authHeaders);
    res.end(out === undefined ? undefined : JSON.stringify(out));
  });
  try {
    server.listen(port);
    await once(server, "listening"); // throws when the port is taken
  } catch (e) {
    await closeRest();
    throw e;
  }
  return {
    pool,
    apiErrors,
    calls,
    /** Refuses the database calls for which `test` returns true, until called with null. */
    refuse: (test) => (refuse = test),
    /** The sign-in service answers everything with this status, until called with null. */
    authDown: (status) => (authDown = status),
    emails,
    renewed,
    /** A session as the browser holds it when its hour is over. */
    expiredSession: async (email) => session((await pool.query("select id, email from auth.users where email = $1", [email])).rows[0], { seconds: -60 }),
    expireLinks: () => resetLinks.forEach((link) => (link.expired = true)),
    stop: async () => {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      await closeRest();
    },
  };
}
