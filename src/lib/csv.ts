/** Minimal RFC 4180 CSV: quoted fields, escaped quotes, newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') field += src[++i];
      else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      rows.push([...row, field]);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((r) => r.some((v) => v.trim()));
}

const PHONE = /^\+?[\d\s().-]+$/;

/** Quote every cell and defuse values a spreadsheet would run as a formula. Phone numbers are safe and stay as they are. */
export function toCsv(rows: (string | null)[][]): string {
  const safe = (v: string) => (PHONE.test(v) ? v : v.replace(/^([=+\-@\t\r])/, "'$1"));
  return rows.map((r) => r.map((v) => `"${safe(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
}
