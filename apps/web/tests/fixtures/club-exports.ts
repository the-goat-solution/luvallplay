// Fixed data for the admin exports and shop emails (Track A step A2, part 3):
// tests/club-output.test.ts builds every workbook and email from it and
// compares the result with tests/fixtures/club-output.json, which was
// captured from the code BEFORE the club's name, locale and currency moved
// out of those files. Synthetic people only.
import type ExcelJS from "exceljs";
import type { Order, Product } from "../../lib/shop-db.ts";
import type { JerseyRegistration } from "../../lib/jersey-db.ts";
import type { FinanceReport } from "../../lib/finance-report.ts";

/** The moment every export is generated at (a Friday evening, club time). */
export const NOW = new Date("2026-11-27T07:30:00Z");
export const ORIGIN = "https://club.output.test";

export const ORDERS: Order[] = [
  {
    id: 41, playerId: 7, email: "mia@output.test", name: "Mia Member", status: "reserved_cash", method: "cash", totalCents: 4500,
    holdExpiresAt: "2026-12-04T10:00:00Z", paidAt: null, collectedAt: null, createdAt: "2026-11-26T03:15:00Z",
    items: [{ label: "Club tee (Men's M)", qty: 1, unitPriceCents: 3000, variantId: 3 }, { label: "Grip tape", qty: 3, unitPriceCents: 500, variantId: 9 }],
    stripePaymentIntentId: null,
  },
  {
    id: 42, playerId: null, email: "pete@output.test", name: "", status: "paid", method: "card", totalCents: 3050,
    holdExpiresAt: null, paidAt: "2026-11-25T21:00:00Z", collectedAt: null, createdAt: "2026-11-25T20:58:00Z",
    items: [{ label: "Club tee (Women's S)", qty: 1, unitPriceCents: 3050, variantId: 4 }],
    stripePaymentIntentId: "pi_output",
  },
  {
    id: 43, playerId: 8, email: "ana@output.test", name: "Ana Ngata", status: "collected", method: "card", totalCents: 1000,
    holdExpiresAt: null, paidAt: "2026-11-20T08:00:00Z", collectedAt: "2026-11-21T07:45:00Z", createdAt: "2026-11-20T07:59:00Z",
    items: [{ label: "Shuttles (tube)", qty: 1, unitPriceCents: 1000, variantId: 12 }],
    stripePaymentIntentId: "pi_output_2",
  },
];

export const PRODUCTS: Product[] = [
  {
    id: 1, slug: "club-tee", kind: "apparel", nameEn: "Club tee", nameVi: "Áo câu lạc bộ", descEn: "", descVi: "", priceCents: 3000, images: [],
    hasFit: true, hasSizes: true, sizeChartMen: null, sizeChartWomen: null, active: true, sort: 1, available: 5,
    variants: [
      { id: 3, fit: "men", size: "M", stock: 6, reserved: 1, sold: 4, available: 5 },
      { id: 4, fit: "women", size: "S", stock: 2, reserved: 0, sold: 2, available: 2 },
    ],
  } as Product,
  {
    id: 2, slug: "shuttles", kind: "gear", nameEn: "Shuttles (tube)", nameVi: "Cầu (ống)", descEn: "", descVi: "", priceCents: 1000, images: [],
    hasFit: false, hasSizes: false, sizeChartMen: null, sizeChartWomen: null, active: true, sort: 2, available: 10,
    variants: [{ id: 12, fit: "unisex", size: "", stock: 11, reserved: 0, sold: 1, available: 10 }],
  } as Product,
];

const reg = (over: Partial<JerseyRegistration>): JerseyRegistration => ({
  id: 1, refCode: "TW-AAA1", firstName: "Mia", lastName: "Member", email: "mia@output.test", phone: "021 000 001", size: "M",
  printName: "MIA", printNumber: 7, printCountry: "NZ", priceCents: 4500, earlyBird: true, status: "paid", paidCents: 5000,
  paidAt: "2026-11-02T01:00:00Z", paidBy: "auto", flags: [], lang: "en", expiresAt: null, createdAt: "2026-11-01T23:00:00Z", ...over,
});

export const JERSEY: JerseyRegistration[] = [
  reg({}),
  reg({ id: 2, refCode: "TW-BBB2", firstName: "Pete", lastName: "Player", email: "pete@output.test", size: "XL", printName: null, printNumber: null, printCountry: null, priceCents: 5500, earlyBird: false, status: "pending", paidCents: null, paidAt: null, paidBy: null, flags: ["same_ip"], expiresAt: "2026-12-01T10:00:00Z", createdAt: "2026-11-20T04:00:00Z" }),
  reg({ id: 3, refCode: null, firstName: "Ana", lastName: "Ngata", email: "ana@output.test", size: "S", priceCents: 0, earlyBird: false, paidCents: 0, paidBy: "free", paidAt: "2026-11-05T02:00:00Z", createdAt: "2026-11-05T02:00:00Z" }),
  reg({ id: 4, refCode: "TW-CCC3", firstName: "Lee", lastName: "Late", email: "lee@output.test", size: "L", status: "released", paidCents: null, paidAt: null, paidBy: null, createdAt: "2026-10-01T02:00:00Z" }),
];

const totals = (receivedCents: number, spentCents: number, receivedCount: number, spentCount: number) => ({ receivedCents, spentCents, netCents: receivedCents - spentCents, receivedCount, spentCount });

export const FINANCE: FinanceReport = {
  entries: [
    { id: 11, kind: "received", name: "Casual session — 21 Nov", category: "casual", method: "card", person: "Mia Member", entryDate: "2026-11-21", amountCents: 1000, notes: null, origin: "stripe", hasReceipt: false, receiptContentType: null, externalUrl: "https://dashboard.stripe.com/payments/pi_output", bankDate: null },
    { id: 12, kind: "spent", name: "Court hire", category: "court_hire", method: "bank_transfer", person: null, entryDate: "2026-11-18", amountCents: 24000, notes: "Two courts, four weeks", origin: "manual", hasReceipt: true, receiptContentType: "application/pdf", externalUrl: null, bankDate: "2026-11-19" },
    { id: 13, kind: "received", name: "Membership", category: "membership", method: "cash", person: "Ana Ngata", entryDate: "2026-11-14", amountCents: 3300, notes: null, origin: "manual", hasReceipt: false, receiptContentType: null, externalUrl: null, bankDate: null },
  ],
  totals: totals(4300, 24000, 2, 1),
  ytd: totals(123450, 98760, 40, 12),
  ytdRange: { from: "2026-04-01", to: "2026-11-27" },
  breakdown: [
    { category: "casual", receivedCents: 1000, spentCents: 0, count: 1 },
    { category: "court_hire", receivedCents: 0, spentCents: 24000, count: 1 },
    { category: "membership", receivedCents: 3300, spentCents: 0, count: 1 },
  ],
  monthly: [{ month: "2026-11", receivedCents: 4300, spentCents: 24000 }],
};

/** The query strings the exports are asked with. */
export const FINANCE_QUERIES = ["preset=this-month", "preset=custom&from=2026-11-01&to=2026-11-27&kind=received&q=court", "preset=all"];
export const SHOP_FILTERS = ["open", "all"];
export const JERSEY_FILTERS = ["", "paid", "unpaid"];

type CellDump = { ref: string; value: unknown; numFmt?: string; font?: unknown; fill?: unknown; alignment?: unknown };

/** A workbook as plain data: properties, and every sheet's settings and non-empty cells with their formats. */
export async function dumpWorkbook(buffer: ArrayBuffer | Uint8Array): Promise<unknown> {
  const { default: Excel } = await import("exceljs");
  const wb = new Excel.Workbook();
  await wb.xlsx.load(buffer as ArrayBuffer);
  const sheets = wb.worksheets.map((ws: ExcelJS.Worksheet) => {
    const cells: CellDump[] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (c) => {
        const v = c.value instanceof Date ? c.value.toISOString() : c.value;
        cells.push({ ref: c.address, value: v, numFmt: c.numFmt, font: c.font, fill: c.fill, alignment: c.alignment });
      });
    });
    return {
      name: ws.name,
      views: ws.views,
      autoFilter: ws.autoFilter,
      merges: (ws.model as { merges?: string[] }).merges,
      widths: ws.columns?.map((c) => c.width) ?? [],
      cells,
    };
  });
  return { creator: wb.creator, sheets };
}
