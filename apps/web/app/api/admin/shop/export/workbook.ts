// The shop export's workbook (Track A step A2, part 3): built from the
// orders, the products and the club's brand only, so it is the same for
// every club except for the club's own name, locale and currency
// (tests/club-output.test.ts).
import ExcelJS from "exceljs";
import { fromMinor } from "@luvallplay/core/money";
import { brandDateTime, excelMoneyFormat, type ClubBrand } from "@/lib/club-brand";
import type { Order, Product } from "@/lib/shop-db";

const NAVY = "FF184467";
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };

export type ShopOrderFilter = "open" | "collected" | "all";

/** Shop orders (the current filter) plus a stock sheet, for handing over at play days and ordering more. */
export async function shopWorkbook(brand: ClubBrand, filter: ShopOrderFilter, orders: Order[], products: Product[]): Promise<{ buffer: ArrayBuffer; filename: string }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = brand.name;
  const sheet = wb.addWorksheet("Orders", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "Order", key: "id", width: 8 },
    { header: "Name", key: "name", width: 24 },
    { header: "Email", key: "email", width: 30 },
    { header: "Items", key: "items", width: 44 },
    { header: "Amount", key: "amount", width: 10, style: { numFmt: excelMoneyFormat(brand) } },
    { header: "Payment", key: "method", width: 10 },
    { header: "Status", key: "status", width: 14 },
    { header: "Ordered", key: "created", width: 18 },
    { header: "Held until", key: "hold", width: 18 },
    { header: "Collected", key: "collected", width: 18 },
  ];
  const when = (iso: string | null) => (iso ? brandDateTime(brand, iso) : "");
  for (const o of orders) {
    sheet.addRow({
      id: o.id,
      name: o.name,
      email: o.email,
      items: o.items.map((i) => i.label).join(", "),
      amount: fromMinor(o.totalCents, brand.currency),
      method: o.method,
      status: o.status.replace("_", " "),
      created: when(o.createdAt),
      hold: o.status === "reserved_cash" ? when(o.holdExpiresAt) : "",
      collected: when(o.collectedAt),
    });
  }
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = HEADER_FILL;
  sheet.autoFilter = { from: "A1", to: "J1" };

  const stock = wb.addWorksheet("Stock", { views: [{ state: "frozen", ySplit: 1 }] });
  stock.columns = [
    { header: "Product", key: "product", width: 34 },
    { header: "Fit", key: "fit", width: 10 },
    { header: "Size", key: "size", width: 8 },
    { header: "In stock", key: "stock", width: 10 },
    { header: "Held", key: "reserved", width: 8 },
    { header: "Available", key: "available", width: 10 },
    { header: "Sold", key: "sold", width: 8 },
  ];
  for (const p of products) {
    for (const v of p.variants) {
      stock.addRow({ product: p.nameEn, fit: v.fit, size: v.size, stock: v.stock, reserved: v.reserved, available: v.available, sold: v.sold });
    }
  }
  const sh = stock.getRow(1);
  sh.font = { bold: true, color: { argb: "FFFFFFFF" } };
  sh.fill = HEADER_FILL;

  return { buffer: (await wb.xlsx.writeBuffer()) as ArrayBuffer, filename: `${brand.slug}-shop-${filter}.xlsx` };
}
