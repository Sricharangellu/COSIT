import { codeOf } from "@/lib/log";

// How pages read from the database. Supabase returns errors instead of throwing them, and a failed read must never look like "nothing there".

type Result<T> = { data: T; error: { code?: string } | null };

/** Names the code only: database messages can quote what someone typed. */
export class ReadError extends Error {
  override name = "ReadError";
  readonly code: string;
  constructor(error: unknown) {
    const code = codeOf(error);
    super(`Could not load (${code})`);
    this.code = code;
  }
}

/** The data of a query, or the error page. Name the type where Supabase cannot work it out: must<Row[]>(...). */
export function must<T>(result: Result<T>): NonNullable<T>;
export function must<T>(result: Result<unknown>): NonNullable<T>;
export function must<T>({ data, error }: Result<unknown>): NonNullable<T> {
  if (error) throw new ReadError(error);
  return data as NonNullable<T>;
}

/** One record, or null if there is none. An address with a malformed id has none either. */
export function maybe<T>({ data, error }: Result<T>): T | null {
  if (error?.code === "22P02") return null;
  if (error) throw new ReadError(error);
  return data;
}

const PAGE = 1000;
/** Supabase returns at most 1000 rows at a time, and a count from a part would be wrong. The query needs a fixed order. */
export async function all<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { code?: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const page = must<T[]>(await query(rows.length, rows.length + PAGE - 1));
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}
