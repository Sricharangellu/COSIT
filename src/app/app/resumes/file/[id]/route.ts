import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";

const TYPE = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" } as const;

/** Sends the exact file of a resume version, always as a download. The database returns only the caller's own files. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase } = await requireUser();
  const { id } = await params;
  if (!jobSearchEnabled() || !z.uuid().safeParse(id).success) notFound();
  const { data, error } = await supabase
    .from("resume_files")
    .select("data, version:resume_versions(file_name, file_type, file_sha256)")
    .eq("version_id", id)
    .maybeSingle<{ data: string; version: { file_name: string; file_type: keyof typeof TYPE; file_sha256: string } }>();
  if (error) throw new Error(`Could not load the file: ${error.message}`);
  if (!data) notFound();
  const bytes = Buffer.from(data.data.slice(2), "hex"); // bytea arrives as "\x..."
  if (createHash("sha256").update(bytes).digest("hex") !== data.version.file_sha256) throw new Error("The stored file does not match its fingerprint");
  const { file_name, file_type } = data.version;
  const name = file_name.toLowerCase().endsWith(`.${file_type}`) ? file_name : `${file_name}.${file_type}`;
  return new Response(bytes, {
    headers: {
      "Content-Type": TYPE[file_type],
      "Content-Disposition": `attachment; filename="resume.${file_type}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox; default-src 'none'",
    },
  });
}
