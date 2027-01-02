import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { logError } from "@/lib/log";
import { callAsVisitor, type Place } from "@/lib/record-error";
import type { FormState } from "@/lib/validation";

// Refuses too many tries to sign in, sign up, or reset or change a password. The numbers are in take_auth_try() in the migrations.
// Off until AUTH_LIMIT_KEY is set. When counting fails, people can still sign in: the failure is logged and the try goes on.

export type Try = "sign_in" | "sign_up" | "reset" | "reset_link" | "password";
const PLACE: Record<Try, Place> = { sign_in: "sign in", sign_up: "sign up", reset: "password reset request", reset_link: "password update", password: "password update" };

/** The first half of an IPv6 address, because one connection usually has all addresses of the second half. IPv4 stays whole. */
export function networkOf(address: string): string | null {
  const ip = address.trim().toLowerCase().split("%")[0]!;
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) !== 6) return null;
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (v4) return v4[1]!;
  const [before = "", after] = ip.split("::") as [string, string?];
  // An IPv4 address at the end takes the place of two groups.
  const groups = (part: string) => part.split(":").filter(Boolean).flatMap((g) => (g.includes(".") ? ["0", "0"] : [g]));
  const [head, tail] = [groups(before), groups(after ?? "")];
  const all = after === undefined ? head : [...head, ...Array<string>(8 - head.length - tail.length).fill("0"), ...tail];
  return all.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":");
}

/** Where the try came from, as Vercel says it. Any other host could pass on whatever the visitor wrote in this header. */
function visitorOf(given: Headers): string | null {
  if (process.env.VERCEL) return networkOf(given.get("x-real-ip") ?? "");
  // Only on a computer. On an unknown host everyone would share this one counter, and could keep each other out.
  return process.env.COSIT_ENV === "local" || process.env.NODE_ENV !== "production" ? "local" : null;
}

const waitText = (seconds: number) => {
  const minutes = Math.ceil(seconds / 60);
  return `Too many tries. Wait about ${minutes} ${minutes === 1 ? "minute" : "minutes"}, then try again.`;
};

/**
 * Counts this try, and returns what to tell the person when there were too many. Call it after the form was read and before the sign-in
 * service is asked. `account`: the email that was typed, or the id of a person who is signed in. The answer never says whether it exists.
 */
export async function tooManyTries(kind: Try, account: string | null): Promise<FormState | null> {
  const secret = process.env.AUTH_LIMIT_KEY;
  if (!secret) return null;
  const given = await headers();
  // Passed on from another copy of this server, which would then look like the visitor. The forms of COSIT never need that.
  if (given.has("x-action-forwarded")) return { error: "Reload the page, then try again." };
  const key = Buffer.from(secret, "base64");
  const code = (text: string) => createHmac("sha256", key).update(text).digest("hex");
  const visitor = visitorOf(given);
  if (!visitor) logError(PLACE[kind], { code: "no_visitor_address" });
  try {
    const answer = await callAsVisitor(
      "take_auth_try",
      { p_proof: code("proof"), p_kind: kind, p_visitor: visitor && code(`visitor:${visitor}`), p_account: account === null ? null : code(`account:${account.trim().toLowerCase()}`) },
      1500,
    );
    const body: unknown = await answer.json();
    if (!answer.ok) logError(PLACE[kind], body);
    // Empty: the key is set here, and its digest is not in the database.
    else if (typeof body !== "number") logError(PLACE[kind], { code: "auth_limit_not_set_up" });
    else if (body > 0) return { error: waitText(body) + (kind === "password" ? " Don't know your password? Log out, then choose “Forgot password?”." : "") };
    else if (body < 0) logError(PLACE[kind], { code: "many_tries_for_one_account" });
  } catch (error) {
    logError(PLACE[kind], error);
  }
  return null;
}
