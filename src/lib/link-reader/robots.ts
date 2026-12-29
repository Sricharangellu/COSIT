// Reads robots.txt as RFC 9309 describes it. No I/O.

/** One spelling for the same path: "%7Ejobs" and "~jobs", "ü" and "%C3%BC". */
const spelling = (path: string) =>
  path
    .toWellFormed()
    .replace(/[^\x21-\x7e]+/g, encodeURIComponent)
    .replace(/%[0-9a-f]{2}/gi, (code) => {
      const char = String.fromCharCode(parseInt(code.slice(1), 16));
      return /[\w.~-]/.test(char) ? char : code.toUpperCase();
    });

/** "*" stands for anything and "$" at the end for the end. Without a regular expression, because strangers write these rules. */
function matches(rule: string, path: string): boolean {
  const toEnd = rule.endsWith("$");
  const [start, ...rest] = (toEnd ? rule.slice(0, -1) : rule).split("*");
  if (!path.startsWith(start)) return false;
  if (!rest.length) return !toEnd || path.length === start.length;
  const last = toEnd ? rest.pop()! : "";
  let at = start.length;
  for (const piece of rest) {
    const found = path.indexOf(piece, at);
    if (found < 0) return false;
    at = found + piece.length;
  }
  return path.length - last.length >= at && path.endsWith(last);
}

const nameOf = (agent: string) => /^[a-z_-]+/i.exec(agent.trim())?.[0].toLowerCase() ?? "";

/** Whether robots.txt lets this program read a path (with its "?" part). The longest rule wins, and "Allow" wins a tie. */
export function mayRead(robots: string, path: string, agent: string): boolean {
  const me = nameOf(agent);
  const mine: [boolean, string][] = [];
  const everyone: [boolean, string][] = [];
  let named = false;
  let into: [boolean, string][][] = [];
  let inRules = true;
  for (const raw of robots.replace(/^\ufeff/, "").split(/[\r\n]+/)) {
    const line = raw.split("#", 1)[0];
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (inRules) into = [];
      inRules = false;
      if (value === "*") into.push(everyone);
      else if (me && nameOf(value) === me) {
        named = true;
        into.push(mine);
      }
    } else if (key === "allow" || key === "disallow") {
      inRules = true;
      if (value) for (const rules of into) rules.push([key === "allow", spelling(value)]);
    }
  }
  const wanted = spelling(path);
  let best = -1;
  let allowed = true;
  for (const [allow, rule] of named ? mine : everyone) {
    if (rule.length < best || (rule.length === best && !allow) || !matches(rule, wanted)) continue;
    best = rule.length;
    allowed = allow;
  }
  return allowed;
}
