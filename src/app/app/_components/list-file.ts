import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { MAX_BULK } from "@/lib/bulk";
import { parseList, type ListDef, type ListState } from "@/lib/filters";
import { listCsv } from "@/lib/list-defs";
import { logError } from "@/lib/log";
import { getTimeZone } from "@/lib/request-timezone";
import { dayKey } from "@/lib/timezone";
import { loadAll } from "./list-data";

const text = (message: string, status: number) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * A list as a CSV file: everything that matches the address, or only the records in `ids`. It is read completely before anything is sent, so
 * an error is an answer in words and never half a file. `open`: what the page makes of the same address. `load`: for an
 * order that the database does not know.
 */
export async function listFile<Row extends { id: string }>(
  request: Request,
  { supabase, def, read, open, load }: { supabase: SupabaseClient; def: ListDef<Row>; read: readonly string[]; open: (params: URLSearchParams) => Promise<ListState> | ListState; load?: (state: ListState, select: string, ids?: string[]) => Promise<Row[]> },
): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const given = params.get("ids");
  params.delete("ids");
  const ids = given === null ? undefined : z.array(z.uuid()).min(1).max(MAX_BULK).safeParse(given.split(","));
  if (ids && !ids.success) return text(`Select 1 to ${MAX_BULK} records.`, 400);
  try {
    // Chosen by hand: the address only says how to sort and which columns.
    const state = ids ? parseList(def, params) : await open(params);
    // Without one of its filters the file would hold more than was asked for.
    if (state.ignored.length) return text(`No file was made. These filters could not be used: ${state.ignored.join(", ")}.`, 400);
    const unique = ids && [...new Set(ids.data)];
    const rows = await (load ? load(state, read.join(), unique) : loadAll<Row>(supabase, def, state, read.join(), unique));
    if (unique && rows.length !== unique.length) return text("No file was made. Some of the selected records no longer exist. Refresh the page and try again.", 409);
    const timeZone = await getTimeZone();
    return new Response(listCsv(def, state, rows, timeZone), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="cosit-${def.page}-${dayKey(new Date(), timeZone)}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return text(`The export did not work. No file was saved. Try again. Reference: ${logError("export", error)}`, 500);
  }
}
