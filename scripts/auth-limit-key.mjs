// Prepares the limit on sign-in tries (docs/engineering/RUNBOOK.md). Prints the one statement to run in the database. It holds a digest, which
// is not secret. Changes nothing by itself and connects to nothing.
//   node scripts/auth-limit-key.mjs                       makes a new key, and shows it once
//   AUTH_LIMIT_KEY=... node scripts/auth-limit-key.mjs    for a key that exists. Shows only the statement
import { createHash, createHmac, randomBytes } from "node:crypto";

const given = process.env.AUTH_LIMIT_KEY;
const key = given ?? randomBytes(32).toString("base64");
if (Buffer.from(key, "base64").length !== 32) {
  console.error("AUTH_LIMIT_KEY must be 32 bytes in base64.");
  process.exit(1);
}
const proof = createHmac("sha256", Buffer.from(key, "base64")).update("proof").digest("hex"); // as in src/lib/auth-limit.ts
const digest = createHash("sha256").update(proof).digest("hex");
if (!given) console.log(`-- Secret, for the setting AUTH_LIMIT_KEY only. Do not save it anywhere else:\n-- ${key}\n`);
console.log(`insert into public.auth_limit_key (digest) values ('${digest}') on conflict (only_one) do update set digest = excluded.digest;`);
