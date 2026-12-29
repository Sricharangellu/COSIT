import { randomBytes } from "node:crypto";
import { after } from "next/server";
import { finishLater, recordError, type Place } from "@/lib/record-error";

// Every problem the server notices is logged here, and never with what someone typed: database and Google messages can quote it.

/** A short error code, if it has the shape of one: a database code, a sign-in code, or the name of an error class. */
export function codeOf(error: unknown): string {
  const { code, name } = typeof error === "object" && error !== null ? (error as { code?: unknown; name?: unknown }) : { code: error, name: undefined };
  for (const value of [code, name]) if (typeof value === "string" && /^[A-Za-z][A-Za-z0-9_]{1,49}$|^[0-9A-Z]{5}$/.test(value)) return value;
  return "unknown";
}

/**
 * Whether the sign-in service could not answer: no connection, a fault of its own, too many requests, or an answer that is not its own.
 * Then nobody knows whether the person is signed in, or whether a password or link is right.
 */
export function signInDown(error: unknown): boolean {
  const { name, status } = (error ?? {}) as { name?: unknown; status?: unknown };
  return name === "AuthRetryableFetchError" || name === "AuthUnknownError" || status === 429 || (typeof status === "number" && status >= 500);
}

/** Logs and records where and what kind of problem, and returns a reference the person can give to support. */
export function logError(place: Place, error: unknown): string {
  const reference = randomBytes(4).toString("hex");
  const code = codeOf(error);
  console.error(JSON.stringify({ level: "error", place, code, reference }));
  const record = () => recordError(place, code, reference);
  try {
    after(record); // once the answer is on its way, so that nobody waits for it
  } catch {
    finishLater(record()); // the request is over, for example while a download still runs
  }
  return reference;
}
