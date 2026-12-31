import { requireUser } from "@/lib/auth";
import { SUBMISSION_LIST, SUBMISSION_READ } from "@/lib/list-defs";
import type { SubmissionListRow } from "@/lib/types";
import { openList } from "../../_components/list-data";
import { listFile } from "../../_components/list-file";

/** The submissions that the page shows for the same address, on all pages, or the chosen ones (`ids`). */
export async function GET(request: Request) {
  const { supabase } = await requireUser();
  return listFile<SubmissionListRow>(request, { supabase, def: SUBMISSION_LIST, read: SUBMISSION_READ, open: async (params) => (await openList(supabase, SUBMISSION_LIST, params)).state });
}
