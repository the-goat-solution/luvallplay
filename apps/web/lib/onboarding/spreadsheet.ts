// A club's member spreadsheet, read on the server: CSV (comma, semicolon or
// tab) or XLSX (the first sheet with data, through exceljs, which the exports
// already use). Size-capped before anything is parsed. The rows are held in
// memory for this one request only and never stored.
import ExcelJS from "exceljs";
import { parseDelimited, toSheet, type Sheet } from "@luvallplay/core/onboarding";
import { checkZip } from "./zip-guard.ts";

export const SPREADSHEET_MAX_BYTES = 2 * 1024 * 1024;
export const SPREADSHEET_MAX_ROWS = 2_000;
export const SPREADSHEET_MAX_COLUMNS = 60;

export type SheetError = "empty" | "too_big" | "unpacks_too_big" | "too_many_rows" | "too_many_columns" | "old_excel" | "unreadable" | "wrong_type";
export class SpreadsheetError extends Error {
  readonly code: SheetError;
  constructor(code: SheetError) {
    super(code);
    this.code = code;
    this.name = "SpreadsheetError";
  }
}

const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const isOle = (b: Uint8Array) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

/** A cell's value as the spreadsheet shows it: dates as YYYY-MM-DD, formulas as their result, rich text as its text. */
function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v) return cellText((v as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ("richText" in v) return (v as ExcelJS.CellRichTextValue).richText.map((r) => r.text).join("");
    if ("text" in v) return String((v as ExcelJS.CellHyperlinkValue).text ?? "");
    if ("error" in v) return "";
  }
  return String(v);
}

async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  // A zip that would unpack past its ceiling is refused before exceljs unpacks it (lib/onboarding/zip-guard.ts).
  const zip = checkZip(bytes);
  if (!zip.ok) throw new SpreadsheetError(zip.reason === "too_big" || zip.reason === "too_many_entries" ? "unpacks_too_big" : "unreadable");
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  } catch {
    throw new SpreadsheetError("unreadable");
  }
  const sheet = book.worksheets.find((ws) => ws.actualRowCount > 0);
  if (!sheet) throw new SpreadsheetError("empty");
  if (sheet.actualRowCount > SPREADSHEET_MAX_ROWS + 5) throw new SpreadsheetError("too_many_rows");
  if (sheet.actualColumnCount > SPREADSHEET_MAX_COLUMNS) throw new SpreadsheetError("too_many_columns");
  const out: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    for (let c = 1; c <= Math.min(row.cellCount, SPREADSHEET_MAX_COLUMNS); c++) cells.push(cellText(row.getCell(c).value).trim());
    out.push(cells);
  });
  return out;
}

/** The file → a sheet (headers and rows), or a SpreadsheetError saying what's wrong in a word. */
export async function readSpreadsheet(file: { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> }): Promise<Sheet> {
  if (!file || file.size === 0) throw new SpreadsheetError("empty");
  if (file.size > SPREADSHEET_MAX_BYTES) throw new SpreadsheetError("too_big");
  const name = file.name.toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  let table: string[][];
  if (isOle(bytes) || name.endsWith(".xls")) throw new SpreadsheetError("old_excel");
  if (isZip(bytes) || name.endsWith(".xlsx")) table = await readXlsx(bytes);
  else if (/\.(csv|tsv|txt)$/.test(name) || !/\.[a-z0-9]+$/.test(name)) {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    if (text.includes("\u0000")) throw new SpreadsheetError("unreadable");
    table = parseDelimited(text);
  } else throw new SpreadsheetError("wrong_type");
  const sheet = toSheet(table);
  if (!sheet.headers.length || !sheet.rows.length) throw new SpreadsheetError("empty");
  if (sheet.headers.length > SPREADSHEET_MAX_COLUMNS) throw new SpreadsheetError("too_many_columns");
  if (sheet.rows.length > SPREADSHEET_MAX_ROWS) throw new SpreadsheetError("too_many_rows");
  return sheet;
}
