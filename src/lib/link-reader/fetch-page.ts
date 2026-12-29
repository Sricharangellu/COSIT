import "server-only";
import { lookup as dnsLookup } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { request, type RequestOptions } from "node:https";
import type { LookupFunction } from "node:net";
import { env } from "@/lib/env";
import { checkAddress, isPublicIp } from "./address";
import { mayRead } from "./robots";

// Opens a page that a person named, from COSIT's own server. That server can reach what the person cannot, so every step is
// checked: the address, what its name resolves to, the socket, and each redirect.
// Never log the address or the technical error.

export type PageDeps = { resolve: (host: string) => Promise<{ address: string; family: 4 | 6 }[]>; request: typeof request };
export type PageFailure = "blocked" | "robots" | "login" | "not_a_page" | "too_large" | "too_slow" | "unreachable";

const AGENT = "COSIT-LinkReader/1.0";
const ALL_MS = 8_000;
const ROBOTS_MS = 3_000;
const PAGE_BYTES = 1_500_000;
const ROBOTS_BYTES = 100_000;
const MAX_REDIRECTS = 3;
/** A real page comes in pieces of a thousand bytes or more. Each piece costs time, however small it is. */
const MAX_PIECES = 20_000;
const MAX_EARLY_HINTS = 10;
/** Looking up a name cannot be stopped and holds one of the few threads of the server, which everyone shares. */
const MAX_READS = 2;
let reads = 0;

const real: PageDeps = {
  resolve: async (host) => (await dnsLookup(host, { all: true })) as { address: string; family: 4 | 6 }[],
  request,
};

class Stop extends Error {
  constructor(readonly failed: PageFailure) {
    super(failed);
  }
}

type Answer = { status: number; headers: IncomingMessage["headers"]; body: Buffer };

/** Resolves the name once and hands back one checked address, so the socket goes where the check looked. */
function checkedLookup(resolve: PageDeps["resolve"]): LookupFunction {
  return (host, options, callback) => {
    const fail = () => callback(new Error("refused"), "", 4);
    resolve(host).then((found) => {
      // One private address among public ones is already an attempt.
      if (!found.length || !found.every((a) => isPublicIp(a.address))) return fail();
      // IPv4 first: not every server has a way out over IPv6, and there is only one try.
      const { address } = found.find((a) => !a.address.includes(":")) ?? found[0];
      const family = address.includes(":") ? 6 : 4;
      if (options.all) callback(null, [{ address, family }]);
      else callback(null, address, family);
    }, fail);
  };
}

/** One request. Reads the body only when `limitOf` gives a number of bytes for this answer. */
function ask(url: URL, accept: string, signal: AbortSignal, deps: PageDeps, limitOf: (status: number, headers: Answer["headers"]) => number): Promise<Answer> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Stop("too_slow"));
    // autoSelectFamily reaches the socket, but the types of https do not know it.
    const options: RequestOptions & { autoSelectFamily: boolean } = {
      protocol: "https:",
      hostname: url.hostname,
      port: 443,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      agent: false,
      autoSelectFamily: false,
      lookup: checkedLookup(deps.resolve),
      // Nothing about the person: no cookies, no language, no referrer.
      headers: { "User-Agent": `${AGENT} (+${env.siteUrl()})`, Accept: accept, "Accept-Encoding": "identity" },
    };
    const req = deps.request(options);
    const finish = (result: Answer | PageFailure | Stop) => {
      signal.removeEventListener("abort", tooSlow);
      if (typeof result === "string") reject(new Stop(result));
      else if (result instanceof Stop) reject(result);
      else resolve(result);
      req.destroy();
    };
    const tooSlow = () => finish("too_slow");
    signal.addEventListener("abort", tooSlow, { once: true });
    const lost = () => finish("unreachable");
    req.on("error", lost);
    req.on("close", lost);
    req.on("socket", (socket) => {
      const check = () => {
        if (!isPublicIp(socket.remoteAddress ?? "")) socket.destroy(new Error("refused"));
      };
      // Before everyone else's listener, so that not a single byte is sent to a wrong address.
      if (socket.connecting) socket.prependOnceListener("connect", check);
      else check();
    });
    let hints = 0;
    req.on("information", () => {
      if ((hints += 1) > MAX_EARLY_HINTS) lost();
    });
    req.on("response", (res) => {
      const status = res.statusCode ?? 0;
      let limit = 0;
      try {
        limit = limitOf(status, res.headers);
      } catch (e) {
        return finish(e instanceof Stop ? e : "unreachable");
      }
      res.on("error", lost);
      if (!limit) return finish({ status, headers: res.headers, body: Buffer.alloc(0) });
      const body = Buffer.allocUnsafe(limit);
      let size = 0;
      let pieces = 0;
      res.on("data", (chunk: Buffer) => {
        pieces += 1;
        if (size + chunk.length > limit || pieces > MAX_PIECES) {
          // finish() stops the rest, except what has arrived already.
          res.removeAllListeners("data");
          return finish("too_large");
        }
        size += chunk.copy(body, size);
      });
      res.on("end", () => finish(res.complete ? { status, headers: res.headers, body: body.subarray(0, size) } : "unreachable"));
    });
    req.end();
  });
}

const isRedirect = (status: number) => [301, 302, 303, 307, 308].includes(status);
const LOGIN_STEP = /^(?:log-?in|sign-?in|sso|auth|oauth2?|authorize|authenticate|authwall)(?:\.[a-z]{2,5})?$/i;
const LOGIN_HOST = /^(?:login|signin|auth|sso|accounts|idp)\./i;
const asksForLogin = (url: URL) => LOGIN_HOST.test(url.hostname) || url.pathname.split("/").some((step) => LOGIN_STEP.test(step));

/** Where a redirect leads, through the same checks as the first address. */
function nextAddress(answer: Answer, from: URL): URL {
  const to = answer.headers.location;
  if (!to || !URL.canParse(to, from)) throw new Stop("unreachable");
  const checked = checkAddress(new URL(to, from).href);
  if ("refused" in checked) throw new Stop("blocked");
  return checked.url;
}

const packed = (headers: Answer["headers"]) => !["", "identity"].includes((headers["content-encoding"] ?? "").trim().toLowerCase());

/** The rules of a site: its robots.txt, or "" when it has none. Rules that cannot be read in full count as "no". */
async function rulesOf(site: URL, all: AbortSignal, deps: PageDeps): Promise<string> {
  const own = new AbortController();
  const timer = setTimeout(() => own.abort(), ROBOTS_MS);
  const signal = AbortSignal.any([all, own.signal]);
  try {
    let url = new URL("/robots.txt", site);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const answer = await ask(url, "text/plain", signal, deps, (status, headers) => {
        if (status < 200 || status >= 300) return 0;
        if (packed(headers)) throw new Stop("robots");
        return ROBOTS_BYTES;
      });
      if (answer.status >= 200 && answer.status < 300) return answer.body.toString("utf8");
      // 429 is not "no rules here", it is "not now".
      if (answer.status >= 400 && answer.status < 500 && answer.status !== 429) return "";
      if (!isRedirect(answer.status)) break;
      url = nextAddress(answer, url);
    }
  } catch (e) {
    // The site cannot be reached at all: say that, and not that it forbids reading.
    if (!(e instanceof Stop) || e.failed === "too_slow" || e.failed === "unreachable") throw e;
  } finally {
    clearTimeout(timer);
  }
  throw new Stop("robots");
}

/** The body as text, in the character set that the answer or the page names. */
function textOf({ headers, body }: Answer): string {
  const named = /charset\s{0,9}=\s{0,9}["']?([\w-]{1,40})/i;
  const charset = named.exec(headers["content-type"] ?? "")?.[1] ?? named.exec(body.toString("latin1", 0, 2048))?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

function pageLimit(status: number, headers: Answer["headers"]): number {
  if (isRedirect(status)) return 0;
  if (status === 401 || status === 403 || status === 407) throw new Stop("login");
  if (status === 429 || status === 451) throw new Stop("blocked");
  if (status < 200 || status >= 300) throw new Stop("unreachable");
  const type = (headers["content-type"] ?? "").split(";", 1)[0].trim().toLowerCase();
  if (status !== 200 || packed(headers) || (type !== "text/html" && type !== "application/xhtml+xml")) throw new Stop("not_a_page");
  return PAGE_BYTES;
}

/** Reads one public web page, or says in one word why not. `deps` is for tests; the checks apply to whatever it returns. */
export async function fetchPage(url: URL, deps: PageDeps = real): Promise<{ html: string; url: URL } | { failed: PageFailure }> {
  const first = checkAddress(url.href);
  if ("refused" in first) return { failed: "blocked" };
  if (reads >= MAX_READS) return { failed: "too_slow" };
  // This read holds its place until its last lookup has ended, also when it gave up before that.
  let open = 0;
  const hold = () => {
    if ((open += 1) === 1) reads += 1;
  };
  const release = () => {
    if ((open -= 1) === 0) reads -= 1;
  };
  const counted: PageDeps = {
    request: deps.request,
    resolve: async (host) => {
      hold();
      try {
        return await deps.resolve(host);
      } finally {
        release();
      }
    },
  };
  hold();
  const all = new AbortController();
  const timer = setTimeout(() => all.abort(), ALL_MS);
  const rules = new Map<string, string>();
  try {
    let at = first.url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      let robots = rules.get(at.host);
      if (robots === undefined) rules.set(at.host, (robots = await rulesOf(at, all.signal, counted)));
      if (!mayRead(robots, `${at.pathname}${at.search}`, AGENT)) return { failed: "robots" };
      const answer = await ask(at, "text/html,application/xhtml+xml", all.signal, counted, pageLimit);
      if (!isRedirect(answer.status)) return { html: textOf(answer), url: at };
      at = nextAddress(answer, at);
      if (asksForLogin(at)) return { failed: "login" };
    }
    return { failed: "unreachable" };
  } catch (e) {
    return { failed: e instanceof Stop ? e.failed : "unreachable" };
  } finally {
    clearTimeout(timer);
    release();
  }
}
