import { describe, expect, it } from "vitest";
import { checkAddress, isPublicIp, UNSUPPORTED_SITES } from "./address";

const refused = (input: string) => {
  const checked = checkAddress(input);
  return "refused" in checked ? checked.refused : "ok";
};

describe("checkAddress", () => {
  it("lets a normal public address through", () => {
    for (const ok of ["https://jobs.example.com/1", " https://example.com:443/a?b=c#d ", "https://EXAMPLE.com", "https://10.example.com", "https://localhost.example.com", "https://notlinkedin.com/x", "https://bücher.example.com/"])
      expect(refused(ok), ok).toBe("ok");
    expect(checkAddress("https://jobs.example.com/a?b=c")).toEqual({ url: new URL("https://jobs.example.com/a?b=c") });
  });

  it("refuses what is not a full web address", () => {
    for (const bad of ["", "jobs.example.com/1", "//example.com", "https://", "https://a b.example.com", "https://exa\nmple.com", "https://user@example.com", "https://user:pw@example.com", "https://trusted.example.com@127.0.0.1/", `https://example.com/${"a".repeat(2000)}`])
      expect(refused(bad), bad).toBe("invalid");
  });

  it("takes https only", () => {
    for (const bad of ["http://example.com", "ftp://example.com/x", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "gopher://example.com", "http://127.0.0.1"])
      expect(refused(bad), bad).toBe("https_only");
  });

  it("refuses local names, other ports and every IP address, however it is written", () => {
    for (const bad of [
      "https://localhost", "https://LOCALHOST", "https://app.localhost", "https://intranet", "https://printer.local", "https://db.internal", "https://metadata.google.internal", "https://nas.home.arpa",
      "https://example.com.", "https://localhost.", "https://example.com:8443", "https://example.com:80", "https://example.com:22",
      "https://127.0.0.1", "https://8.8.8.8", "https://127.1", "https://2130706433", "https://0x7f000001", "https://0x7f.0.0.1", "https://0177.0.0.1", "https://017700000001", "https://0", "https://127.0.0.1.",
      "https://169.254.169.254/latest/meta-data", "https://１２７.0.0.1", "https://127。0。0。1", "https://%31%32%37.0.0.1",
      "https://[::1]", "https://[::]", "https://[::ffff:127.0.0.1]", "https://[::ffff:7f00:1]", "https://[2606:4700:4700::1111]", "https://[fd00::1]", "https://[64:ff9b::7f00:1]",
    ])
      expect(refused(bad), bad).toBe("not_public");
  });

  it("does not read the sites on the list, their subdomains or the same companies in other countries", () => {
    for (const site of UNSUPPORTED_SITES) for (const host of [site, `www.${site}`]) expect(refused(`https://${host}/jobs/1`), host).toBe("unsupported_site");
    for (const host of ["uk.linkedin.com", "indeed.co.uk", "de.indeed.com", "www.glassdoor.co.in", "www.monster.de", "lnkd.in"]) expect(refused(`https://${host}/x`), host).toBe("unsupported_site");
  });
});

describe("isPublicIp", () => {
  it.each([
    "0.0.0.0", "0.255.255.255", "10.0.0.1", "10.255.255.255", "100.64.0.1", "100.127.255.255", "127.0.0.1", "127.255.255.254", "169.254.169.254", "172.16.0.1", "172.31.255.255",
    "192.0.0.1", "192.0.2.1", "192.88.99.1", "192.168.0.1", "192.168.255.255", "198.18.0.1", "198.19.255.255", "198.51.100.7", "203.0.113.7", "224.0.0.1", "239.255.255.255", "240.0.0.1", "255.255.255.255",
    "::", "::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "::ffff:808:808", "::8.8.8.8", "64:ff9b::808:808", "64:ff9b:1::1", "100::1", "fc00::1", "fd12:3456::1", "fe80::1", "fec0::1", "ff02::1",
    "2001::1", "2001:0:4136:e378::1", "2001:1ff::1", "2001:db8::1", "2002:7f00:1::1", "3fff::1", "3fff:fff::1", "5f00::1", "4000::1",
    // Not in the normal form, so not an address at all.
    "", "localhost", "127.1", "2130706433", "0x7f000001", "0177.0.0.1", "8.8.8", "8.8.8.8 ", "fe80::1%en0", "2606:4700::1%en0", "[2606:4700::1]",
  ])("refuses %s", (ip) => expect(isPublicIp(ip)).toBe(false));

  it.each([
    "1.1.1.1", "8.8.8.8", "9.255.255.255", "11.0.0.0", "100.63.255.255", "100.128.0.0", "126.255.255.255", "128.0.0.1", "169.253.255.255", "169.255.0.0", "172.15.255.255", "172.32.0.0",
    "192.0.1.1", "192.0.3.0", "192.167.255.255", "192.169.0.0", "198.17.255.255", "198.20.0.0", "223.255.255.255",
    "2606:4700:4700::1111", "2a00:1450:4001:81b::200e", "2001:200::1", "2001:4860:4860::8888", "2003::1", "3ffe::1",
  ])("allows %s", (ip) => expect(isPublicIp(ip)).toBe(true));
});
