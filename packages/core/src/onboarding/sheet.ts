// A spreadsheet as text: CSV reading, and the masked sample the AI mapping
// sees. Pure. (XLSX is read in apps/web with exceljs, into the same shape.)

export type Sheet = { headers: string[]; rows: string[][]; /** The row number the first data row has in the file (1-based; 2 when the header is the first row). */ firstLine?: number };

/** Comma, semicolon or tab: whichever splits the first lines into the most columns (outside quotes). A title line above the header doesn't decide it. */
export function sniffDelimiter(text: string): "," | ";" | "\t" {
  const first = text.replace(/^\uFEFF/, "").split(/\r?\n/, 6).join("\n");
  const count = (d: string) => {
    let n = 0;
    let quoted = false;
    for (const c of first) {
      if (c === '"') quoted = !quoted;
      else if (c === d && !quoted) n++;
    }
    return n;
  };
  const [best, n] = ([",", ";", "\t"] as const).map((d) => [d, count(d)] as const).sort((a, b) => b[1] - a[1])[0];
  return n > 0 ? best : ",";
}

/** RFC 4180: quoted fields, doubled quotes, CRLF or LF, the delimiter inside quotes. Blank lines are dropped. */
export function parseDelimited(text: string, delimiter: string = sniffDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

/**
 * Rows → a sheet: the first row with at least two filled cells is the header
 * (a title line above it is skipped); headers are trimmed and a blank one is
 * named by its column letter; every row has the header's length.
 */
export function toSheet(table: readonly (readonly unknown[])[]): Sheet {
  const text = table.map((r) => r.map((c) => (c === null || c === undefined ? "" : String(c))));
  const at = text.findIndex((r) => r.filter((c) => c.trim()).length >= 2);
  if (at < 0) return { headers: [], rows: [] };
  const width = Math.max(...text.slice(at).map((r) => r.length));
  const letter = (n: number): string => (n < 26 ? String.fromCharCode(65 + n) : letter(Math.floor(n / 26) - 1) + String.fromCharCode(65 + (n % 26)));
  const headers = Array.from({ length: width }, (_, c) => (text[at][c] ?? "").trim().replace(/\s+/g, " ").slice(0, 80) || `Column ${letter(c)}`);
  const rows = text.slice(at + 1).map((r) => Array.from({ length: width }, (_, c) => (r[c] ?? "").trim()));
  return { headers, rows, firstLine: at + 2 };
}

// ── What the AI mapping is shown ───────────────────────────────────────────

const EMAILISH = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONEISH = /^\+?[\d\s().-]{7,}$/;
const DATEISH = /^(\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}|\d{4}-\d{2}-\d{2}.*|\d{5}(\.\d+)?)$/;
const WORDY = /\p{L}/u;

/**
 * One cell as the AI may see it. An email keeps only its shape ("j***@***.***"),
 * a phone number its punctuation with every digit a 9, a date stays as it is
 * (its order is the point), any other word keeps its first letter and length
 * ("J***"), unless it is a short choice word everyone's sheet shares (Monthly,
 * Tue, Yes). Cut to 40 characters.
 */
export function maskCell(raw: string): string {
  const v = raw.trim().slice(0, 40);
  if (!v) return "";
  if (EMAILISH.test(v)) return `${v[0]}***@***.***`;
  if (DATEISH.test(v)) return v;
  if (PHONEISH.test(v)) return v.replace(/\d/g, "9");
  if (/^\d+([.,]\d+)?$/.test(v)) return v.replace(/\d/g, "9");
  if (WORDY.test(v) && /^(monthly|quarterly|month|months|quarter|term|annual|yearly|casual|yes|no|y|n|true|false|active|expired|lapsed|paid|unpaid|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d+\s*months?)$/i.test(v)) return v;
  return v.replace(/(\p{L})([\p{L}\p{M}'’.-]*)/gu, (_, first: string, rest: string) => first + "*".repeat(Math.min(rest.length, 8)));
}

/** The header row and at most five rows, masked: all that leaves the server for the AI mapping. */
export function maskedSample(sheet: Sheet, max = 5): { headers: string[]; rows: string[][] } {
  return {
    headers: sheet.headers.map((h) => h.slice(0, 60)),
    rows: sheet.rows
      .filter((r) => r.some((c) => c.trim()))
      .slice(0, Math.min(max, 5))
      .map((r) => r.map(maskCell)),
  };
}
