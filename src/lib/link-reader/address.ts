import { BlockList, isIP } from "node:net";
import { siteOf } from "@/lib/gmail-parse";

// Which addresses COSIT's server may open for a person. No I/O. Server side only, because it uses node:net.

/** Sites that are not read; people paste the text instead. A cautious start, not a reading of anyone's terms. */
export const UNSUPPORTED_SITES = ["linkedin.com", "indeed.com", "glassdoor.com", "ziprecruiter.com", "dice.com", "monster.com"] as const;
/** The same companies in other countries, such as indeed.co.uk, and LinkedIn's short links. */
const UNSUPPORTED_ELSEWHERE = /^(?:(?:linkedin|indeed|glassdoor|ziprecruiter|monster)\.(?:[a-z]{2}|com?\.[a-z]{2})|lnkd\.in)$/;
const LOCAL_NAMES = ["localhost", "local", "internal", "home.arpa", "localdomain", "lan"];
const MAX_ADDRESS = 2000;

const within = (host: string, name: string) => host === name || host.endsWith(`.${name}`);

/** Checks an address before it is opened, the first one and every redirect. What the name resolves to is checked when connecting. */
export function checkAddress(input: string): { url: URL } | { refused: "invalid" | "https_only" | "not_public" | "unsupported_site" } {
  const text = input.trim();
  if (!text || text.length > MAX_ADDRESS || /\s/.test(text) || !URL.canParse(text)) return { refused: "invalid" };
  const url = new URL(text);
  if (url.protocol !== "https:") return { refused: "https_only" };
  if (url.username || url.password) return { refused: "invalid" };
  // URL has turned decimal, octal and hex forms into a normal IP address by now. Node does not call lookup() for those.
  const host = url.hostname;
  if (url.port || host.startsWith("[") || isIP(host) || !host.includes(".") || host.endsWith(".") || LOCAL_NAMES.some((n) => within(host, n))) return { refused: "not_public" };
  if (UNSUPPORTED_SITES.some((s) => within(host, s)) || UNSUPPORTED_ELSEWHERE.test(siteOf(host))) return { refused: "unsupported_site" };
  return { url };
}

const listOf = (type: "ipv4" | "ipv6", subnets: string[]) => {
  const list = new BlockList();
  for (const subnet of subnets) {
    const [net, bits] = subnet.split("/");
    list.addSubnet(net, Number(bits), type);
  }
  return list;
};
const REFUSED_4 = listOf("ipv4", [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24",
  "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
]);
/** Everything else, such as ::1, fc00::/7, fe80::/10, mapped (::ffff:0:0/96) and NAT64 (64:ff9b::/96) addresses, is outside and so refused. */
const PUBLIC_6 = listOf("ipv6", ["2000::/3"]);
const REFUSED_6 = listOf("ipv6", ["2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"]);

/** Whether this is an address on the public internet, written in the normal form. */
export function isPublicIp(ip: string): boolean {
  const version = ip.includes("%") ? 0 : isIP(ip);
  if (version === 4) return !REFUSED_4.check(ip, "ipv4");
  return version === 6 && PUBLIC_6.check(ip, "ipv6") && !REFUSED_6.check(ip, "ipv6");
}
