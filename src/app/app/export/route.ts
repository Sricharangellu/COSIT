import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { BY_PERSON, EXPORT_TABLES, readme, rowsToCsv, type Row } from "@/lib/export";
import { logError } from "@/lib/log";
import type { ResumeVersion } from "@/lib/job-search";
import { must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import { dayKey } from "@/lib/timezone";
import { safeFileName, zip, type ZipEntry } from "@/lib/zip";
import { all } from "../_components/search-data";

/** Downloads everything in the person's own workspace as one ZIP. Sent piece by piece: hosts limit the size of other answers. */
export async function GET() {
  const { supabase, user } = await requireUser();
  if (!jobSearchEnabled()) notFound();
  const { data: workspace, error } = await supabase.rpc("personal_workspace");
  if (error || !workspace) return new Response(`Your data could not be exported. Go back and try again. Reference: ${logError("export", error)}`, { status: 500 });
  const day = dayKey(new Date(), await getTimeZone());

  const parts = zip(entries(supabase, workspace, user, day));
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await parts.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      } catch (e) {
        // Breaks the download off. A ZIP without its end cannot be opened, so it never looks complete.
        logError("export", e);
        controller.error(e);
      }
    },
    async cancel() {
      await parts.return(undefined);
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="cosit-export-${day}.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}

async function* entries(supabase: SupabaseClient, workspace: string, user: { id: string; email?: string }, day: string): AsyncGenerator<ZipEntry> {
  const csv = (file: string, rows: Row[]): ZipEntry => ({ name: `${file}.csv`, data: Buffer.from(rowsToCsv(rows)) });
  const profile = must<Row>(await supabase.from("profiles").select("*").eq("id", user.id).single());
  yield csv("profile", [{ email: user.email ?? null, ...profile }]);
  const counts = [{ file: "profile", about: "Your account", count: 1 }];

  const files: { id: string; name: string; sha: string }[] = [];
  const resumeNames = new Map<unknown, unknown>();
  for (const { file, table, select = "*", about } of EXPORT_TABLES) {
    // Preferences have one row per person and no id.
    const order = table === "search_preferences" ? "workspace_id" : "id";
    const [column, owner] = BY_PERSON.has(table) ? ["user_id", user.id] : ["workspace_id", workspace];
    let rows = await all<Row>((from, to) => supabase.from(table).select(select).eq(column, owner).order(order).range(from, to));
    rows.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    if (table === "resumes") for (const r of rows) resumeNames.set(r.id, r.name);
    if (table === "resume_versions") {
      const taken = new Set<string>();
      rows = (rows as (Row & ResumeVersion)[]).map((v) => {
        if (!v.file_type || !v.file_sha256) return { ...v, exported_file: null };
        const name = safeFileName(`${resumeNames.get(v.resume_id) ?? "Resume"}, version ${v.number}`, v.file_type, taken);
        files.push({ id: v.id, name, sha: v.file_sha256 });
        return { ...v, exported_file: name };
      });
    }
    if (rows.length) yield csv(file, rows);
    counts.push({ file, about, count: rows.length });
  }
  for (const { id, name, sha } of files) {
    const file = must<{ data: string }>(await supabase.from("resume_files").select("data").eq("version_id", id).eq("workspace_id", workspace).single());
    const bytes = Buffer.from(file.data.slice(2), "hex"); // bytea arrives as "\x..."
    if (createHash("sha256").update(bytes).digest("hex") !== sha) throw new Error("A stored file does not match its fingerprint");
    yield { name: `resume-files/${name}`, data: bytes };
  }
  yield { name: "README.txt", data: Buffer.from(readme(day, counts, files.length)) };
}
