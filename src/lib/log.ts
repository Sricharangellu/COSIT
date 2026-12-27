import { randomBytes } from "node:crypto";

// Every problem the server notices is logged here, and never with what someone typed: database and Google messages can quote it.

/** A short error code, if it has the shape of one: a database code, a sign-in code, or the name of an error class. */
export function codeOf(error: unknown): string {
  const { code, name } = typeof error === "object" && error !== null ? (error as { code?: unknown; name?: unknown }) : { code: error, name: undefined };
  for (const value of [code, name]) if (typeof value === "string" && /^[A-Za-z][A-Za-z0-9_]{1,49}$|^[0-9A-Z]{5}$/.test(value)) return value;
  return "unknown";
}

/** Logs where and what kind of problem, and returns a reference the person can give to support. `place` is fixed text from the code. */
export function logError(place: string, error: unknown): string {
  const reference = randomBytes(4).toString("hex");
  console.error(JSON.stringify({ level: "error", place, code: codeOf(error), reference }));
  return reference;
}
