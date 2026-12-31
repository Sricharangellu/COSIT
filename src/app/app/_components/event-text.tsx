import Link from "next/link";
import { Fragment } from "react";
import { formatDate } from "@/components/ui";
import type { Part } from "@/lib/timeline";
import type { VersionOption } from "./resume-data";

/** A sentence of describeEvent(): links the resume versions, and shows moments in the person's time zone. `versions`: null when they were not read. */
export function EventText({ parts, versions, timeZone }: { parts: Part[]; versions: VersionOption[] | null; timeZone: string }) {
  const show = (part: Part) => {
    if (typeof part === "string") return part;
    if ("at" in part) return formatDate(part.at, true, timeZone);
    if ("dayOf" in part) return formatDate(part.dayOf, false, timeZone);
    if ("day" in part) return formatDate(part.day, false, "UTC");
    if (!versions) return "a saved version";
    const v = versions.find((x) => x.id === part.version);
    return v ? <Link href={`/app/resumes/${v.resumeId}`} className="text-indigo-600 hover:underline">{v.label}</Link> : "a deleted version";
  };
  return parts.map((part, i) => <Fragment key={i}>{show(part)}</Fragment>);
}
