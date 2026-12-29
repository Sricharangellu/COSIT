import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { skillsNamed } from "@/lib/job-score";
import type { Resume } from "@/lib/job-search";
import { must } from "@/lib/query";
import { all } from "./search-data";

export type VersionOption = { id: string; resumeId: string; label: string; archived: boolean };
type Row = { id: string; number: number; resume: Pick<Resume, "id" | "name" | "archived_at"> };

/** Every version to choose from, newest first within a resume. */
export async function loadVersionOptions(supabase: SupabaseClient): Promise<VersionOption[]> {
  const rows = await all<Row>((from, to) => supabase.from("resume_versions").select("id, number, resume:resumes(id, name, archived_at)").order("number", { ascending: false }).order("id").range(from, to));
  return rows
    .sort((a, b) => a.resume.name.localeCompare(b.resume.name) || a.resume.id.localeCompare(b.resume.id))
    .map((v) => ({ id: v.id, resumeId: v.resume.id, label: `${v.resume.name}, version ${v.number}`, archived: v.resume.archived_at !== null }));
}

export type Suggestion = { resumeId: string; versionId: string; label: string; named: string[]; missing: string[] };

/** The resume whose newest version names most of the skills a job asks for. Only the text counts: files are not read. */
export async function suggestResume(supabase: SupabaseClient, skills: string[]): Promise<Suggestion | null> {
  if (!skills.length) return null;
  type WithNewest = { id: string; name: string; kind: string; versions: { id: string; number: number; content: string | null }[] };
  const resumes = must<WithNewest[]>(
    await supabase
      .from("resumes")
      .select("id, name, kind, versions:resume_versions(id, number, content)")
      .is("archived_at", null)
      .order("created_at")
      .order("number", { referencedTable: "resume_versions", ascending: false })
      .limit(1, { referencedTable: "resume_versions" }),
  );
  const best = resumes
    .flatMap((r) => r.versions.map((v) => ({ r, v, named: skillsNamed(v.content ?? "", skills) })))
    .sort((a, b) => b.named.length - a.named.length)[0];
  if (!best?.named.length) return null;
  return { resumeId: best.r.id, versionId: best.v.id, label: `${best.r.name}, version ${best.v.number}`, named: best.named, missing: skills.filter((s) => !best.named.includes(s)) };
}
