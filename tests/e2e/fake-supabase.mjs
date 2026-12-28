// LOCAL TESTING ONLY. Stands in for a Supabase project: the real PostgREST (Supabase's data API) over a local Postgres
// with the real migrations, and a small imitation of the sign-in service that confirms emails at once.
import { spawn } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, request } from "node:http";
import pg from "pg";

const b64 = (v) => Buffer.from(v).toString("base64url");

/** Needs the PostgREST program: set POSTGREST to its path, or have it on the PATH. */
export async function startFakeSupabase(port, database) {
  const secret = randomBytes(32).toString("hex");
  const restPort = port + 1;
  const pool = new pg.Pool({ database });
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
      PGRST_SERVER_HOST: "127.0.0.1",
      PGRST_SERVER_PORT: String(restPort),
    },
  });
  let log = "";
  rest.stderr.on("data", (d) => (log += d));
  let failed;
  rest.on("error", (e) => (failed = e));
  for (let i = 0; ; i++) {
    if (failed || rest.exitCode !== null) throw new Error(`PostgREST did not start: ${failed?.message ?? log}`);
    if (await fetch(`http://127.0.0.1:${restPort}/roles`).then((r) => r.status < 500, () => false)) break;
    if (i > 60) throw new Error(`PostgREST did not answer: ${log}`);
    await new Promise((r) => setTimeout(r, 250));
  }

  const passwords = new Map();
  const ended = new Set(); // sessions that were logged out
  const sessionsOf = new Map();
  const resetLinks = new Map();
  const emails = []; // password reset links, oldest first
  const sign = (data) => createHmac("sha256", secret).update(data).digest("base64url");
  const userOf = (u) => ({ id: u.id, email: u.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
  const fromLink = new Set(); // sessions opened by an emailed link: these may set a password without the current one
  const session = (u) => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const session_id = randomUUID();
    sessionsOf.set(u.id, [...(sessionsOf.get(u.id) ?? []), session_id]);
    const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ sub: u.id, email: u.email, exp, session_id, role: "authenticated" }))}`;
    return { access_token: `${body}.${sign(body)}`, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: randomUUID(), user: userOf(u) };
  };
  const caller = (req) => {
    const [head, payload, signature] = (req.headers.authorization ?? "").replace("Bearer ", "").split(".");
    if (!signature || signature !== sign(`${head}.${payload}`)) return null;
    const who = JSON.parse(Buffer.from(payload, "base64url").toString());
    return ended.has(who.session_id) ? null : who;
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
      const { access_token, refresh_token } = session(link.user);
      fromLink.add(sessionsOf.get(link.user.id).at(-1));
      target.hash = String(new URLSearchParams({ access_token, refresh_token, token_type: "bearer", type: "recovery" }));
    }
    return target.href;
  }

  async function auth(path, who, body, method, query) {
    if (path === "user") {
      const { rows } = await pool.query("select id, email from auth.users where id = $1", [who?.sub]);
      if (rows[0] && method === "PUT") {
        // As with "Require current password" on. Other sessions stay, so that the app has to end them itself.
        if (!fromLink.has(who.session_id) && passwords.get(rows[0].email) !== body.current_password) return [400, { code: "current_password_invalid", msg: "refused" }];
        if (passwords.get(rows[0].email) === body.password) return [422, { code: "same_password", msg: "same" }];
        passwords.set(rows[0].email, body.password);
      }
      return rows[0] ? [200, userOf(rows[0])] : [401, { code: "no_session", msg: "no session" }];
    }
    if (path === "logout") {
      const scope = query.get("scope");
      for (const id of (who && sessionsOf.get(who.sub)) ?? []) if (scope === "global" || (scope === "others") !== (id === who.session_id)) ended.add(id);
      return [204];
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
      return [200, email.startsWith("unconfirmed") ? userOf(rows[0]) : session(rows[0])];
    }
    if (path === "token") {
      const { rows } = await pool.query("select id, email from auth.users where email = $1", [email]);
      if (rows[0] && passwords.get(email) === body.password) return [200, session(rows[0])];
      return [400, { code: "invalid_credentials", msg: "Invalid login credentials" }];
    }
    return [404, {}];
  }

  const apiErrors = [];
  const calls = []; // "GET /rest/v1/contacts?..." for every database call
  let refuse = null;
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
      const target = request({ host: "127.0.0.1", port: restPort, method: req.method, path: req.url.replace("/rest/v1", ""), headers }, (r) => {
        if (r.statusCode >= 400) {
          let text = "";
          r.on("data", (d) => (text += d)).on("end", () => apiErrors.push(`${req.method} ${url.pathname} ${r.statusCode} ${text}`));
        }
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      target.on("error", () => res.writeHead(502).end());
      return req.pipe(target);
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
    // Without the version, as Supabase sends it, the app cannot read the error codes.
    res.writeHead(status, { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" });
    res.end(out === undefined ? undefined : JSON.stringify(out));
  });
  await new Promise((r) => server.listen(port, r));
  return {
    pool,
    apiErrors,
    calls,
    /** Refuses the database calls for which `test` returns true, until called with null. */
    refuse: (test) => (refuse = test),
    emails,
    expireLinks: () => resetLinks.forEach((link) => (link.expired = true)),
    stop: async () => {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      rest.kill();
      await pool.end();
    },
  };
}
