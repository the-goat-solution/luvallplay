import { NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/security";
import { listOrdersForAdmin, listProductsForAdmin } from "@/lib/shop-db";
import { auditedRoute } from "@/lib/admin-audit";
import { clubBrand } from "@/lib/club";
import { shopWorkbook } from "./workbook";

export const runtime = "nodejs";

// Shop orders (the current filter) plus a stock sheet, for handing over at
// play days and for ordering more from the supplier (./workbook.ts).
export const GET = auditedRoute("export.shop", async function GET(request: Request) {
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = new URL(request.url);
  const f = url.searchParams.get("orders");
  const filter = f === "collected" || f === "all" ? f : "open";
  const [orders, products, brand] = await Promise.all([listOrdersForAdmin(filter), listProductsForAdmin(), clubBrand()]);
  const { buffer, filename } = await shopWorkbook(brand, filter, orders, products);
  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}, { stepUp: true });
