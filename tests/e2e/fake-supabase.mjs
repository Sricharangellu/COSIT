// LOCAL TESTING ONLY. A small stand-in for the Supabase web API, so the real app can be tested in a browser against
// a real Postgres with the real migrations. It runs every request as the anon or authenticated role, so row-level
// security applies exactly as in Supabase. It supports only the calls this app makes, and confirms emails at once.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import pg from "pg";

const COLUMNS = /^[a-z_, ]+$/;
const EMBED = "role, workspaces(id, name, type)";

export async function startFakeSupabase(port, database) {
  const pool = new pg.Pool({ database });
  const passwords = new Map();
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const userOf = (u) => ({ id: u.id, email: u.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
  const session = (u) => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: u.id, email: u.email, exp, role: "authenticated" })}.${Buffer.from("test").toString("base64url")}`;
    return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: randomUUID(), user: userOf(u) };
  };
  const caller = (req) => {
    const payload = (req.headers.authorization ?? "").split(".")[1];
    try {
      return JSON.parse(Buffer.from(payload, "base64url").toString());
    } catch {
      return null;
    }
  };

  async function asCaller(who, sql, values) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [who?.sub ?? ""]);
      await c.query(`set local role ${who ? "authenticated" : "anon"}`);
      const { rows } = await c.query(sql, values);
      await c.query("commit");
      return rows;
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  }

  async function rest(url, who, body) {
    const name = url.pathname.split("/").pop();
    if (!/^[a-z_]+$/.test(name)) throw new Error("bad name");
    if (url.pathname.includes("/rpc/")) {
      const keys = Object.keys(body).filter((k) => /^[a-z_]+$/.test(k));
      const sql = `select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
      const rows = await asCaller(who, sql, keys.map((k) => body[k]));
      const scalar = rows.length === 1 && Object.keys(rows[0]).length === 1 && name in rows[0];
      return scalar ? rows[0][name] || null : rows;
    }
    const select = url.searchParams.get("select").replaceAll(",", ", ").replace(/ +/g, " ");
    const values = [];
    const where = [];
    let tail = "";
    for (const [k, v] of url.searchParams) {
      if (k === "select") continue;
      if (k === "order") tail = ` order by ${v.replace(/^([a-z_]+)(\.(asc|desc))?.*$/, "$1 $3")}${tail}`;
      else if (k === "limit") tail += ` limit ${Number(v)}`;
      else if (v === "is.null") where.push(`${k} is null`);
      else if (v.startsWith("eq.")) where.push(`${k} = $${values.push(v.slice(3))}`);
      else throw new Error(`fake Supabase does not support ${k}=${v}`);
    }
    const embed = select === EMBED;
    if (!embed && !COLUMNS.test(select)) throw new Error(`fake Supabase does not support select=${select}`);
    const columns = embed ? "role, (select jsonb_build_object('id', w.id, 'name', w.name, 'type', w.type) from public.workspaces w where w.id = workspace_id) as workspaces" : select;
    return asCaller(who, `select ${columns} from public.${name}${where.length ? ` where ${where.join(" and ")}` : ""}${tail}`, values);
  }

  async function auth(url, who, body) {
    const path = url.pathname.replace("/auth/v1/", "");
    if (path === "user") {
      const { rows } = await pool.query("select id, email from auth.users where id = $1", [who?.sub]);
      return rows[0] ? [200, userOf(rows[0])] : [401, { code: "no_session", msg: "no session" }];
    }
    if (path === "logout") return [204];
    if (path === "signup") {
      const email = body.email.toLowerCase();
      const { rows } = await pool.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1, $2, now()) returning id, email", [email, body.data ?? {}]);
      passwords.set(email, body.password);
      return [200, session(rows[0])];
    }
    if (path === "token") {
      const { rows } = await pool.query("select id, email from auth.users where email = $1", [String(body.email).toLowerCase()]);
      if (rows[0] && passwords.get(rows[0].email) === body.password) return [200, session(rows[0])];
      return [400, { code: "invalid_credentials", msg: "Invalid login credentials" }];
    }
    return [404, {}];
  }

  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, "http://localhost");
    const body = raw ? JSON.parse(raw) : {};
    let status = 200;
    let out;
    try {
      if (url.pathname.startsWith("/auth/")) [status, out] = await auth(url, caller(req), body);
      else out = await rest(url, caller(req), body);
    } catch (e) {
      status = 400;
      out = { code: e.code, message: e.message };
    }
    res.writeHead(status, { "content-type": "application/json" });
    res.end(out === undefined ? undefined : JSON.stringify(out));
  });
  await new Promise((r) => server.listen(port, r));
  return { pool, stop: async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await pool.end(); } };
}
