// Before Claude edits a file: protects secrets and migrations that are already on main.
// Exit code 2 stops the edit and tells Claude why.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname } from "node:path";

const input = JSON.parse(readFileSync(0, "utf8"));
const file = input.tool_input?.file_path ?? "";
const stop = (why) => {
  console.error(why);
  process.exit(2);
};

if (/^\.env/.test(basename(file)) && basename(file) !== ".env.example") {
  stop("Environment files hold secrets. Ask the user to change them, and add new names to .env.example.");
}

if (/supabase\/migrations\/[^/]+\.sql$/.test(file)) {
  let onMain = false;
  try {
    execFileSync("git", ["cat-file", "-e", `origin/main:supabase/migrations/${basename(file)}`], { cwd: dirname(file), stdio: "ignore" });
    onMain = true;
  } catch {
    // A new migration, or no origin/main to compare with.
  }
  if (onMain) stop("This migration is on main and may be applied to a live database. Add a new migration instead.");
}
