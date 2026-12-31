// Loaded into the app by capture.mjs: invented job sites, so that no test opens a real one. The app itself has no switch for this, and all
// of its checks still run: names resolve to invented addresses, and a request asks the app's own `lookup` where to connect before it is
// led to a server on this computer. A name that is not in the list does not exist, and every request goes to that server or nowhere.
import http from "node:http";
import https from "node:https";
import dns from "node:dns/promises";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";

const PUBLIC = "93.184.215.14";
const HOSTS = {
  "jobs.example.org": [PUBLIC],
  "login.example.org": [PUBLIC],
  "slow.example.org": [PUBLIC],
  "inside.example.org": ["10.0.0.5"],
  "mixed.example.org": [PUBLIC, "127.0.0.1"],
};
const job = {
  "@context": "https://schema.org",
  "@type": "JobPosting",
  title: "Senior Data Engineer",
  hiringOrganization: { name: "Acme Analytics" },
  jobLocation: { address: { addressLocality: "Austin", addressRegion: "TX" } },
  identifier: { value: "JR-1042" },
  employmentType: "FULL_TIME",
  description: "<p>Requirements</p><ul><li>5+ years of experience with Python</li><li>Airflow</li></ul><p>&lt;img src=x onerror=window.hacked=1&gt;</p>",
};
const PAGES = {
  "/1": `<title>Job</title><script type="application/ld+json">${JSON.stringify(job)}</script>`,
  "/none": "<p>Nothing here</p>",
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/robots.txt") return res.writeHead(404).end();
  if (req.headers.host.startsWith("login.")) return res.writeHead(302, { Location: "https://login.example.org/signin" }).end();
  const body = PAGES[url.pathname];
  setTimeout(() => res.writeHead(body ? 200 : 404, { "Content-Type": "text/html; charset=utf-8" }).end(body), req.headers.host.startsWith("slow.") ? 3000 : 0);
});
server.unref();
const listening = new Promise((done) => server.listen(0, "127.0.0.1", done));

const realLookup = dns.lookup;
dns.lookup = async (host, options) => {
  if (!/[a-z]/i.test(host) || host === "localhost") return realLookup(host, options);
  const found = HOSTS[host];
  if (!found) throw Object.assign(new Error("no such name"), { code: "ENOTFOUND" });
  return found.map((address) => ({ address, family: 4 }));
};
https.request = (options) => {
  const agent = new http.Agent();
  agent.createConnection = () => {
    const socket = net.connect({
      host: options.hostname,
      port: server.address().port,
      autoSelectFamily: false,
      lookup: (host, o, done) =>
        options.lookup(host, o, (error, address) => {
          if (error) return done(error, "", 4);
          Object.defineProperty(socket, "remoteAddress", { get: () => address });
          done(null, "127.0.0.1", 4);
        }),
    });
    return socket;
  };
  return http.request({ ...options, protocol: "http:", port: undefined, defaultPort: 80, agent });
};
syncBuiltinESMExports();
await listening;
