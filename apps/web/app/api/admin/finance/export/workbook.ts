// The financial report's workbook (Track A step A2, part 3): a
// Transactions sheet (live SUMIF totals, frozen header, autofilter) and a
// Summary sheet (period vs year-to-date, plus a breakdown by source). Built
// from the report and the club's brand only (tests/club-output.test.ts).
import ExcelJS from "exceljs";
import { fromMinor } from "@luvallplay/core/money";
import { brandDateTime, clubTimeLabel, excelMoneyFormat, type ClubBrand } from "@/lib/club-brand";
import {
  categoryLabel,
  describeNonDateFilters,
  financialYearLabel,
  financialYearOf,
  formatRange,
  methodLabel,
  presetLabel,
  signedCents,
  type FinanceFilters,
  type FinanceTotals,
} from "@/lib/finance";
import type { FinanceReport } from "@/lib/finance-report";

const NAVY = "FF184467";
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
const TOTAL_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2EFE3" } };

// A 'YYYY-MM-DD' key as a real Excel date. exceljs converts Dates using UTC,
// so UTC midnight lands on exactly that calendar day in every timezone.
function excelDate(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/**
 * The Financials table with exactly the filters applied on the page.
 * `origin` is the site the receipt links point at; `today` the club's date key.
 */
export async function financeWorkbook(
  brand: ClubBrand,
  report: FinanceReport,
  filters: FinanceFilters,
  { origin, today, now }: { origin: string; today: string; now: Date },
): Promise<{ buffer: ArrayBuffer; filename: string }> {
  const MONEY_FORMAT = excelMoneyFormat(brand, { negativeRed: true });
  // Excel stores money as floating point major units; minor → major here is
  // exact for every amount in the currency, and the cell's number format
  // does the rest. All arithmetic before this point is integer minor units.
  const dollars = (cents: number) => fromMinor(cents, brand.currency);

  const periodText = `${formatRange(filters.from, filters.to)}${
    filters.preset !== "custom" ? ` (${presetLabel(filters.preset)})` : ""
  }`;
  const filterText = describeNonDateFilters(filters).join(" · ") || "None";
  const generatedText = brandDateTime(brand, now);

  const wb = new ExcelJS.Workbook();
  wb.creator = brand.name;
  wb.created = now;
  // Recalculate the SUMIF totals when the file is opened.
  wb.calcProperties.fullCalcOnLoad = true;

  // ── Transactions ────────────────────────────────────────────────────────
  const ws = wb.addWorksheet("Transactions", {
    views: [{ state: "frozen", ySplit: 6 }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.columns = [
    { key: "no", width: 6 },
    { key: "date", width: 13 },
    { key: "name", width: 42 },
    { key: "type", width: 11 },
    { key: "source", width: 22 },
    { key: "method", width: 17 },
    { key: "person", width: 24 },
    { key: "amount", width: 15 },
    { key: "receipt", width: 16 },
    { key: "notes", width: 36 },
  ];

  ws.mergeCells("A1:J1");
  ws.getCell("A1").value = `${brand.name} — Financial report`;
  ws.getCell("A1").font = { bold: true, size: 14, color: { argb: NAVY } };
  ws.getCell("A2").value = `Period: ${periodText}`;
  ws.getCell("A3").value = `Filters: ${filterText}`;
  ws.getCell("A4").value = `Generated: ${generatedText} (${clubTimeLabel(brand)})`;
  for (const ref of ["A2", "A3", "A4"]) ws.getCell(ref).font = { color: { argb: "FF555555" } };

  const HEADER_ROW = 6;
  const header = ws.getRow(HEADER_ROW);
  header.values = [
    "No.",
    "Date",
    "Name",
    "Type",
    "Source",
    "Method",
    "Associated person",
    `Amount (${brand.currency})`,
    "Invoice / receipt",
    "Notes",
  ];
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = HEADER_FILL;
  header.alignment = { vertical: "middle" };
  header.height = 20;
  header.getCell(8).alignment = { horizontal: "right", vertical: "middle" };

  report.entries.forEach((entry, index) => {
    const row = ws.getRow(HEADER_ROW + 1 + index);
    row.values = [
      index + 1,
      excelDate(entry.entryDate),
      entry.name,
      entry.kind === "received" ? "Received" : "Spent",
      categoryLabel(entry.category),
      methodLabel(entry.method),
      entry.person ?? "",
      dollars(signedCents(entry)),
      "",
      entry.notes ?? "",
    ];
    row.getCell(2).numFmt = "d mmm yyyy";
    row.getCell(8).numFmt = MONEY_FORMAT;
    row.getCell(4).font = {
      color: { argb: entry.kind === "received" ? "FF1A7A3C" : "FFB00020" },
    };
    const link = entry.hasReceipt
      ? { text: "View receipt", hyperlink: `${origin}/api/admin/finance/receipts/${entry.id}` }
      : entry.externalUrl
        ? { text: "View in Stripe", hyperlink: entry.externalUrl }
        : null;
    if (link) {
      row.getCell(9).value = link;
      row.getCell(9).font = { color: { argb: "FF1E5A8A" }, underline: true };
    }
  });

  const firstData = HEADER_ROW + 1;
  const lastData = HEADER_ROW + report.entries.length;
  const hasRows = report.entries.length > 0;
  if (hasRows) {
    ws.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: lastData, column: 10 } };
  }

  // Totals use live formulas (so they stay right if someone edits or
  // filters rows in Excel), each with the server-computed value cached as
  // the result for viewers that don't recalculate.
  const typeRange = `D${firstData}:D${lastData}`;
  const amountRange = `H${firstData}:H${lastData}`;
  const totalsStart = lastData + 2;
  const totalRows: [string, string | null, number][] = [
    ["Total received", hasRows ? `SUMIF(${typeRange},"Received",${amountRange})` : null, report.totals.receivedCents],
    ["Total spent", hasRows ? `-SUMIF(${typeRange},"Spent",${amountRange})` : null, report.totals.spentCents],
    ["Net (received − spent)", hasRows ? `SUM(${amountRange})` : null, report.totals.netCents],
  ];
  totalRows.forEach(([label, formula, cents], i) => {
    const row = ws.getRow(totalsStart + i);
    row.getCell(7).value = label;
    row.getCell(8).value = formula ? { formula, result: dollars(cents) } : dollars(cents);
    row.getCell(8).numFmt = MONEY_FORMAT;
    for (const c of [7, 8]) {
      row.getCell(c).font = { bold: true };
      row.getCell(c).fill = TOTAL_FILL;
    }
  });

  const ytdStart = totalsStart + totalRows.length + 1;
  const ytdLabel = `Year to date (${formatRange(report.ytdRange.from, report.ytdRange.to)})`;
  ws.getRow(ytdStart).getCell(7).value = ytdLabel;
  ws.getRow(ytdStart).getCell(7).font = { bold: true, color: { argb: NAVY } };
  (
    [
      ["YTD received", report.ytd.receivedCents],
      ["YTD spent", report.ytd.spentCents],
      ["YTD net", report.ytd.netCents],
    ] as const
  ).forEach(([label, cents], i) => {
    const row = ws.getRow(ytdStart + 1 + i);
    row.getCell(7).value = label;
    row.getCell(8).value = dollars(cents);
    row.getCell(8).numFmt = MONEY_FORMAT;
  });

  // ── Summary ─────────────────────────────────────────────────────────────
  const summary = wb.addWorksheet("Summary");
  summary.columns = [{ width: 28 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 14 }];
  summary.getCell("A1").value = "Financial summary";
  summary.getCell("A1").font = { bold: true, size: 14, color: { argb: NAVY } };
  summary.getCell("A2").value = `Period: ${periodText}`;
  summary.getCell("A3").value = `Filters: ${filterText}`;

  const head = summary.getRow(5);
  head.values = ["", "Selected period", `Year to date (FY ${financialYearLabel(financialYearOf(report.ytdRange.from))})`];
  styleHeader(head, 3);

  const summaryRows: [string, (t: FinanceTotals) => number, boolean][] = [
    ["Received", (t) => t.receivedCents, true],
    ["Spent", (t) => t.spentCents, true],
    ["Net", (t) => t.netCents, true],
    ["Transactions", (t) => t.receivedCount + t.spentCount, false],
  ];
  summaryRows.forEach(([label, pick, money], i) => {
    const row = summary.getRow(6 + i);
    row.values = [
      label,
      money ? dollars(pick(report.totals)) : pick(report.totals),
      money ? dollars(pick(report.ytd)) : pick(report.ytd),
    ];
    if (money) {
      row.getCell(2).numFmt = MONEY_FORMAT;
      row.getCell(3).numFmt = MONEY_FORMAT;
    }
    if (label === "Net") row.font = { bold: true };
  });

  const bdHeader = summary.getRow(11);
  bdHeader.values = ["By source (selected period)", "Received", "Spent", "Net", "Entries"];
  styleHeader(bdHeader, 5);
  report.breakdown.forEach((b, i) => {
    const row = summary.getRow(12 + i);
    row.values = [
      categoryLabel(b.category),
      dollars(b.receivedCents),
      dollars(b.spentCents),
      dollars(b.receivedCents - b.spentCents),
      b.count,
    ];
    for (const c of [2, 3, 4]) row.getCell(c).numFmt = MONEY_FORMAT;
  });
  const bdTotal = summary.getRow(12 + report.breakdown.length);
  bdTotal.values = [
    "Total",
    dollars(report.totals.receivedCents),
    dollars(report.totals.spentCents),
    dollars(report.totals.netCents),
    report.totals.receivedCount + report.totals.spentCount,
  ];
  bdTotal.font = { bold: true };
  for (const c of [1, 2, 3, 4, 5]) bdTotal.getCell(c).fill = TOTAL_FILL;
  for (const c of [2, 3, 4]) bdTotal.getCell(c).numFmt = MONEY_FORMAT;

  const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  const rangePart =
    filters.from || filters.to
      ? `${filters.from ?? "start"}-to-${filters.to ?? today}`
      : "all-time";
  return { buffer, filename: `${brand.slug}-financials-${rangePart}.xlsx` };
}

function styleHeader(row: ExcelJS.Row, columns: number) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  for (let c = 1; c <= columns; c++) {
    row.getCell(c).fill = HEADER_FILL;
    if (c > 1) row.getCell(c).alignment = { horizontal: "right" };
  }
}
