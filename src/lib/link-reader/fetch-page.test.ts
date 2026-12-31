import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import net, { type AddressInfo, type LookupFunction, type Socket } from "node:net";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { fetchPage, type PageDeps } from "./fetch-page";

// Everything runs against a server on 127.0.0.1. fetchPage() has no switch for that: the test hands it a `request` that behaves like
// the real one, asks the `lookup` it was given where to connect, and only then leads the socket to the local server.

const PUBLIC = "93.184.215.14";
const OTHER = "2606:4700:4700::1111";
type Handler = (req: IncomingMessage, res: ServerResponse) => void;
let server: http.Server;
let port: number;
let connections: number;
let seen: IncomingMessage[];
let page: Handler;
let robots: Handler;
let sockets: Set<Socket>;
/** The addresses that sockets were led to, and the options of each request. */
let led: string[];
let asked: https.RequestOptions[];

const html = (body = "<title>Job</title>") => (_: IncomingMessage, res: ServerResponse) => void res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(body);
const status = (code: number, headers: http.OutgoingHttpHeaders = {}, body = "") => (_: IncomingMessage, res: ServerResponse) => void res.writeHead(code, headers).end(body);
const to = (location: string, code = 302) => status(code, { Location: location });

beforeEach(async () => {
  [connections, seen, led, asked, sockets] = [0, [], [], [], new Set()];
  page = html();
  robots = status(404);
  server = http.createServer((req, res) => {
    seen.push(req);
    (req.url === "/robots.txt" ? robots : page)(req, res);
  });
  server.on("connection", (socket) => {
    connections += 1;
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  port = (server.address() as AddressInfo).port;
});
afterEach(async () => {
  vi.useRealTimers();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

/** `appear`: the address the socket says it is connected to. By default the one that the lookup gave. */
const requestVia = (appear?: string) =>
  ((options: https.RequestOptions) => {
    asked.push(options);
    // An own agent, because Node ignores createConnection when `agent` is false and would then go out to the internet.
    const agent = new http.Agent();
    agent.createConnection = () => {
      const lookup: LookupFunction = (host, o, done) =>
        options.lookup!(host, o, (error, address) => {
          if (error) return done(error, "", 4);
          led.push(address as string);
          Object.defineProperty(socket, "remoteAddress", { get: () => appear ?? (address as string) });
          done(null, "127.0.0.1", 4);
        });
      const socket = net.connect({ host: options.hostname!, port, lookup, autoSelectFamily: false });
      return socket;
    };
    return http.request({ ...options, protocol: "http:", port, defaultPort: port, agent });
  }) as unknown as PageDeps["request"];
const answers = (...list: string[]) => list.map((address) => ({ address, family: address.includes(":") ? (6 as const) : (4 as const) }));
const resolve = vi.fn<PageDeps["resolve"]>();
beforeEach(() => void resolve.mockReset().mockImplementation(async () => answers(PUBLIC)));
const open = (address: string, request = requestVia()) => fetchPage(new URL(address), { resolve, request });
const JOB = "https://jobs.example.com/1?a=b";

describe("fetchPage", () => {
  it("reads a page, and says nothing about the person", async () => {
    expect(await open(JOB)).toEqual({ html: "<title>Job</title>", url: new URL(JOB) });
    expect(seen.map((r) => r.url)).toEqual(["/robots.txt", "/1?a=b"]);
    for (const { headers } of seen) {
      expect(Object.keys(headers).sort()).toEqual(["accept", "accept-encoding", "connection", "host", "user-agent"]);
      expect(headers["user-agent"]).toMatch(/^COSIT-LinkReader\/1\.0 \(\+https?:\/\/\S+\)$/);
      expect(headers).toMatchObject({ host: "jobs.example.com", "accept-encoding": "identity" });
    }
    for (const options of asked) {
      expect(options).toMatchObject({ protocol: "https:", port: 443, agent: false, autoSelectFamily: false, method: "GET" });
      // Left to Node, which then checks the certificate against the host.
      for (const key of ["rejectUnauthorized", "servername", "checkServerIdentity", "ca", "auth"]) expect(options).not.toHaveProperty(key);
    }
  });

  it("closes every connection at the end", async () => {
    await open(JOB);
    await vi.waitFor(() => expect(sockets.size).toBe(0));
    expect(connections).toBe(2);
  });

  it("reads the character set that the answer or the page names", async () => {
    const latin = Buffer.from("<meta charset=iso-8859-1><title>Büro</title>", "latin1");
    page = (_, res) => void res.writeHead(200, { "Content-Type": "text/html" }).end(latin);
    expect(await open(JOB)).toMatchObject({ html: expect.stringContaining("Büro") });
    page = (_, res) => void res.writeHead(200, { "Content-Type": "application/xhtml+xml; charset=nonsense" }).end("Büro");
    expect(await open(JOB)).toMatchObject({ html: "Büro" });
  });
});

describe("where fetchPage connects", () => {
  /** The real node:https, only with the port of the local server: whatever address comes out of the lookup is really connected to. */
  const realRequest = ((options: https.RequestOptions) => https.request({ ...options, port })) as unknown as PageDeps["request"];

  it.each([
    ["a private address", ["127.0.0.1"]],
    ["one public and one private address", [PUBLIC, "127.0.0.1"]],
    ["one private and one public address", ["127.0.0.1", PUBLIC]],
    ["a mapped address", ["::ffff:127.0.0.1"]],
    ["the IPv6 loopback", ["::1"]],
    ["the metadata service", ["169.254.169.254"]],
    ["no address", []],
    ["something that is no address", ["localhost"]],
  ])("does not connect when the name has %s", async (_, list) => {
    resolve.mockImplementation(async () => answers(...list));
    expect(await open("https://rebind.example.com/", realRequest)).toEqual({ failed: "unreachable" });
    expect(await open("https://rebind.example.com/")).toEqual({ failed: "unreachable" });
    expect([connections, led]).toEqual([0, []]);
  });

  it("would connect without the check, so the counter counts", async () => {
    https.request({ hostname: "127.0.0.1", port }).on("error", () => {}).end();
    await vi.waitFor(() => expect(connections).toBe(1));
  });

  it("asks for the name once per request and connects to that answer, so a name cannot change in between", async () => {
    resolve.mockImplementationOnce(async () => answers(PUBLIC)).mockImplementation(async () => answers("127.0.0.1"));
    expect(await open("https://rebind.example.com/")).toEqual({ failed: "unreachable" });
    // robots.txt came from the public address. The page was never asked for.
    expect([led, connections, seen.map((r) => r.url)]).toEqual([[PUBLIC], 1, ["/robots.txt"]]);
    expect(resolve).toHaveBeenCalledTimes(2);

    resolve.mockReset().mockImplementation(async () => answers(OTHER, PUBLIC));
    await open(JOB);
    expect(led.slice(1)).toEqual([PUBLIC, PUBLIC]);
    expect(resolve).toHaveBeenCalledTimes(2);
    resolve.mockReset().mockImplementation(async () => answers(OTHER));
    await open(JOB);
    expect(led.slice(3)).toEqual([OTHER, OTHER]);
  });

  it("gives a list when Node asks for all addresses", async () => {
    await open(JOB);
    const got = await new Promise((done) => asked[0].lookup!("jobs.example.com", { all: true }, (error, list) => done([error, list])));
    expect(got).toEqual([null, [{ address: PUBLIC, family: 4 }]]);
  });

  it("sends nothing when the socket ends up somewhere else", async () => {
    let bytes = 0;
    server.on("connection", (socket) => socket.on("data", (d) => (bytes += d.length)));
    expect(await open(JOB, requestVia("127.0.0.1"))).toEqual({ failed: "unreachable" });
    await vi.waitFor(() => expect(sockets.size).toBe(0));
    expect([bytes, seen]).toEqual([0, []]);
  });

  it("does not even start TLS with the real node:https when the socket ends up somewhere else", async () => {
    let bytes = 0;
    server.on("connection", (socket) => socket.on("data", (d) => (bytes += d.length)));
    const astray = ((options: https.RequestOptions) => https.request({ ...options, port, lookup: (_host, _options, done) => done(null, "127.0.0.1", 4) })) as unknown as PageDeps["request"];
    expect(await open(JOB, astray)).toEqual({ failed: "unreachable" });
    await vi.waitFor(() => expect([connections, sockets.size]).toEqual([1, 0]));
    expect(bytes).toBe(0);
  });

  it("does not open an address that was not checked before", async () => {
    for (const bad of ["http://jobs.example.com/", "https://127.0.0.1/", "https://2130706433/", "https://[::1]/", "https://localhost/", "https://jobs.example.com:8443/", "https://u:p@jobs.example.com/", "https://www.linkedin.com/jobs/1"])
      expect(await open(bad), bad).toEqual({ failed: "blocked" });
    expect([connections, resolve.mock.calls]).toEqual([0, []]);
  });
});

describe("redirects", () => {
  it("follows up to three, with the rules of each site", async () => {
    page = (req, res) => {
      const next: Record<string, string> = { "/1?a=b": "/2", "/2": "https://apply.example.org/3", "/3": "4" };
      return (next[req.url!] ? to(next[req.url!], 301) : html())(req, res);
    };
    expect(await open(JOB)).toMatchObject({ url: new URL("https://apply.example.org/4") });
    expect(seen.map((r) => r.headers.host! + r.url)).toEqual([
      "jobs.example.com/robots.txt", "jobs.example.com/1?a=b", "jobs.example.com/2", "apply.example.org/robots.txt", "apply.example.org/3", "apply.example.org/4",
    ]);
    robots = (req, res) => (req.headers.host === "apply.example.org" ? status(200, {}, "User-agent: *\nDisallow: /") : status(404))(req, res);
    expect(await open(JOB)).toEqual({ failed: "robots" });
    expect(seen.at(-1)!.url).toBe("/robots.txt");
  });

  it.each([
    "http://jobs.example.com/", "https://127.0.0.1/", "https://10.0.0.1/", "https://169.254.169.254/latest/meta-data", "https://2130706433/", "https://0x7f.1/", "https://[::1]/", "https://[::ffff:10.0.0.1]/",
    "//localhost/", "https://db.internal/", "https://jobs.example.com:8080/", "https://a:b@jobs.example.com/", "file:///etc/passwd", "https://www.linkedin.com/jobs/1",
  ])("does not follow one to %s", async (target) => {
    page = to(target);
    expect(await open(JOB)).toEqual({ failed: "blocked" });
    expect(seen).toHaveLength(2);
  });

  it("does not follow one to a name with a private address", async () => {
    page = to("https://inside.example.org/");
    resolve.mockImplementation(async (host) => answers(host === "inside.example.org" ? "192.168.0.10" : PUBLIC));
    expect(await open(JOB)).toEqual({ failed: "unreachable" });
    expect(connections).toBe(2);
  });

  it("stops in a loop, and without a target", async () => {
    page = to("/1?a=b");
    expect(await open(JOB)).toEqual({ failed: "unreachable" });
    expect(seen.filter((r) => r.url !== "/robots.txt")).toHaveLength(4);
    for (const broken of [status(302), to("https://")]) {
      page = broken;
      expect(await open(JOB)).toEqual({ failed: "unreachable" });
    }
  });

  it("stops at a login", async () => {
    for (const target of ["/login?next=/1", "/users/sign-in", "/account/Login.aspx", "https://login.example.org/x", "/oauth2/authorize"]) {
      page = to(target);
      expect(await open(JOB), target).toEqual({ failed: "login" });
    }
    expect(seen.every((r) => r.url === "/robots.txt" || r.url === "/1?a=b")).toBe(true);
    page = (req, res) => (req.url === "/1?a=b" ? to("/jobs/login-engineer") : html())(req, res);
    expect(await open(JOB)).toHaveProperty("html");
  });
});

describe("answers that are not a page", () => {
  it.each([[401, "login"], [403, "login"], [404, "unreachable"], [410, "unreachable"], [429, "blocked"], [451, "blocked"], [500, "unreachable"], [503, "unreachable"], [204, "not_a_page"], [206, "not_a_page"], [304, "unreachable"]] as const)("status %i: %s", async (code, failed) => {
    page = status(code, { "Content-Type": "text/html" });
    expect(await open(JOB)).toEqual({ failed });
  });

  it("takes HTML only", async () => {
    for (const type of ["application/pdf", "application/json", "text/plain", "image/svg+xml", "text/htmlx", ""]) {
      page = status(200, type ? { "Content-Type": type } : {}, "<title>x</title>");
      expect(await open(JOB), type).toEqual({ failed: "not_a_page" });
    }
  });

  it("never unpacks a compressed answer", async () => {
    const small = gzipSync(Buffer.alloc(5_000_000));
    for (const encoding of ["gzip", "br", "deflate", "zstd", "identity, gzip"]) {
      page = (_, res) => void res.writeHead(200, { "Content-Type": "text/html", "Content-Encoding": encoding }).end(small);
      expect(await open(JOB), encoding).toEqual({ failed: "not_a_page" });
    }
    page = status(200, { "Content-Type": "text/html", "Content-Encoding": "identity" }, "x");
    expect(await open(JOB)).toMatchObject({ html: "x" });
  });

  const endless: Handler = (_, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    const more = () => {
      while (!res.destroyed && res.write("x".repeat(50_000)));
      if (!res.destroyed) res.once("drain", more);
    };
    more();
  };
  it("stops an endless page, whatever its length says", async () => {
    page = endless;
    expect(await open(JOB)).toEqual({ failed: "too_large" });
    await vi.waitFor(() => expect(sockets.size).toBe(0));
    page = html("x".repeat(1_500_000));
    expect(await open(JOB)).toHaveProperty("html");
    page = html("x".repeat(1_500_001));
    expect(await open(JOB)).toEqual({ failed: "too_large" });
  });

  it("does not wait through endless notices before the answer", async () => {
    page = (req) => {
      const more = () => {
        while (!req.socket.destroyed) if (!req.socket.write("HTTP/1.1 103 Early Hints\r\nLink: <a>\r\n\r\n".repeat(100))) return void req.socket.once("drain", more);
      };
      more();
    };
    expect(await open(JOB)).toEqual({ failed: "unreachable" });
  }, 2000);

  it("stops a page that comes in absurdly small pieces, long before its end", async () => {
    let sent = 0;
    page = (req) => {
      req.socket.write("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nTransfer-Encoding: chunked\r\n\r\n");
      const more = () => {
        while (sent < 1_490_000 && !req.socket.destroyed) {
          sent += 1000;
          if (!req.socket.write("1\r\nx\r\n".repeat(1000))) return void req.socket.once("drain", more);
        }
        if (!req.socket.destroyed) req.socket.end("0\r\n\r\n");
      };
      more();
    };
    expect(await open(JOB)).toEqual({ failed: "too_large" });
    expect(sent).toBeLessThan(1_000_000);
    page = (_, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      for (let i = 0; i < 15_000; i += 1) res.write("abcdefghij".repeat(9));
      res.end("end");
    };
    expect(await open(JOB)).toEqual({ html: `${"abcdefghij".repeat(135_000)}end`, url: new URL(JOB) });
  });

  it("does not take half a page for a page", async () => {
    page = (_, res) => {
      res.writeHead(200, { "Content-Type": "text/html", "Content-Length": 1000 }).write("<title>Half");
      setTimeout(() => res.destroy(), 20);
    };
    expect(await open(JOB)).toEqual({ failed: "unreachable" });
    page = (req) => void req.socket.destroy();
    expect(await open(JOB)).toEqual({ failed: "unreachable" });
    page = (req) => void req.socket.end("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n");
    expect(await open(JOB)).toEqual({ failed: "unreachable" });
    page = status(200, { "Content-Type": "text/html", "X-Long": "x".repeat(100_000) }, "x");
    expect(await open(JOB)).toEqual({ failed: "unreachable" });
  });

  it("says nothing technical when the name does not exist or the request cannot be made", async () => {
    resolve.mockRejectedValue(new Error("getaddrinfo ENOTFOUND secret.example.com"));
    expect(await open(JOB)).toEqual({ failed: "unreachable" });
    const broken = (() => {
      throw new Error("secret");
    }) as unknown as PageDeps["request"];
    expect(await open(JOB, broken)).toEqual({ failed: "unreachable" });
  });

  describe("time", () => {
    /** Whether the answer is there after so many milliseconds. Only the timers of fetchPage are moved, not the network's. */
    async function after(ms: number, ready: () => boolean) {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      let result: unknown = "waiting";
      const done = open(JOB).then((r) => (result = r));
      for (let i = 0; !ready() && i < 100_000; i += 1) await new Promise((next) => setImmediate(next));
      vi.advanceTimersByTime(ms - 1);
      for (let i = 0; i < 20; i += 1) await new Promise((next) => setImmediate(next));
      const early = result;
      vi.advanceTimersByTime(1);
      await done;
      expect(vi.getTimerCount()).toBe(0);
      return [early, result];
    }
    const SLOW = ["waiting", { failed: "too_slow" }];
    const pageAsked = () => seen.some((r) => r.url !== "/robots.txt");

    it("gives up after 8 seconds without an answer", async () => {
      page = () => {};
      expect(await after(8000, pageAsked)).toEqual(SLOW);
      await vi.waitFor(() => expect(sockets.size).toBe(0));
    });

    it("counts a body that comes in drops", async () => {
      let drops = 0;
      page = (_, res) => {
        res.writeHead(200, { "Content-Type": "text/html" });
        const timer = setInterval(() => (res.destroyed ? clearInterval(timer) : (drops += 1, res.write("x"))), 5);
      };
      expect(await after(8000, () => drops > 5)).toEqual(SLOW);
    });

    it("counts the lookup of the name, also one that never ends", async () => {
      let end = () => {};
      resolve.mockImplementation(async () => (seen.length ? new Promise((done) => (end = () => done([]))) : answers(PUBLIC)));
      expect(await after(8000, () => resolve.mock.calls.length === 2)).toEqual(SLOW);
      expect(connections).toBe(1);
      end();
    });

    it("gives robots.txt 3 seconds, and does not read the page then", async () => {
      robots = () => {};
      expect(await after(3000, () => seen.length === 1)).toEqual(SLOW);
      expect(pageAsked()).toBe(false);
    });

    it("does not connect when a slow lookup answers too late", async () => {
      let answer = () => {};
      resolve.mockImplementation(() => new Promise((done) => (answer = () => done(answers(PUBLIC)))));
      expect(await after(3000, () => resolve.mock.calls.length === 1)).toEqual(SLOW);
      vi.useRealTimers();
      answer();
      await new Promise((next) => setTimeout(next, 30));
      expect(connections).toBe(0);
    });
  });
});

describe("many reads at once", () => {
  it("reads two pages at a time, and turns the third away without looking up its name", async () => {
    const waiting: (() => void)[] = [];
    page = (req, res) => void waiting.push(() => html()(req, res));
    const two = [open(JOB), open("https://other.example.org/2")];
    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    const lookups = resolve.mock.calls.length;
    expect(await open("https://third.example.org/")).toEqual({ failed: "too_slow" });
    expect(resolve).toHaveBeenCalledTimes(lookups);
    waiting.forEach((answer) => answer());
    for (const result of await Promise.all(two)) expect(result).toHaveProperty("html");
    page = html();
    expect(await open(JOB)).toHaveProperty("html");
  });

  it("counts a lookup that is still running after its reader gave up", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const answer: (() => void)[] = [];
    resolve.mockImplementation(() => new Promise((done) => answer.push(() => done(answers(PUBLIC)))));
    const two = [open(JOB), open(JOB)];
    for (let i = 0; answer.length < 2 && i < 100_000; i += 1) await new Promise((next) => setImmediate(next));
    vi.advanceTimersByTime(3000);
    expect(await Promise.all(two)).toEqual([{ failed: "too_slow" }, { failed: "too_slow" }]);
    expect(await open(JOB)).toEqual({ failed: "too_slow" });
    expect(resolve).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    answer.forEach((late) => late());
    await new Promise((next) => setImmediate(next));
    resolve.mockImplementation(async () => answers(PUBLIC));
    expect(await open(JOB)).toHaveProperty("html");
  });
});

describe("robots.txt", () => {
  const pages = () => seen.filter((r) => r.url !== "/robots.txt").length;

  it("is obeyed, with the question part of the address", async () => {
    robots = status(200, {}, "User-agent: *\nDisallow: /*a=b");
    expect(await open(JOB)).toEqual({ failed: "robots" });
    expect(pages()).toBe(0);
    expect(await open("https://jobs.example.com/1?a=c")).toHaveProperty("html");
    robots = status(200, {}, "User-agent: *\nDisallow: /\nUser-agent: COSIT-LinkReader\nAllow: /");
    expect(await open(JOB)).toHaveProperty("html");
  });

  it("allows reading when there is none", async () => {
    for (const code of [400, 401, 403, 404, 410]) {
      robots = status(code, {}, "User-agent: *\nDisallow: /");
      expect(await open(JOB), String(code)).toHaveProperty("html");
    }
  });

  it("forbids reading when it cannot be read in full", async () => {
    for (const bad of [status(500), status(503), status(429), status(304), to("https://127.0.0.1/"), to("http://jobs.example.com/robots.txt"), to("/robots.txt"), status(200, { "Content-Encoding": "gzip" }, "x"), status(200, {}, "#".repeat(100_001))]) {
      robots = bad;
      expect(await open(JOB)).toEqual({ failed: "robots" });
    }
    robots = (req) => void req.socket.destroy();
    expect(await open(JOB)).toEqual({ failed: "unreachable" });
    expect(pages()).toBe(0);
  });

  it("follows its redirects through the same checks", async () => {
    robots = (req, res) => (req.headers.host === "www.example.org" ? status(200, {}, "User-agent: *\nDisallow: /1") : to("https://www.example.org/robots.txt"))(req, res);
    expect(await open(JOB)).toEqual({ failed: "robots" });
    expect(resolve.mock.calls.map(([host]) => host)).toEqual(["jobs.example.com", "www.example.org"]);
  });
});
