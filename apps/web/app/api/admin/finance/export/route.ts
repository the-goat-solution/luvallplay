import { clubBrand, clubClock } from "@/lib/club";
import { getClubToday } from "@/lib/dates";
import { parseFinanceFilters } from "@/lib/finance";
import { loadFinanceReport } from "@/lib/finance-report";
import { checkRateLimit, getClientIp, isAdminRequest } from "@/lib/security";
import { auditedRoute } from "@/lib/admin-audit";
import { NextResponse } from "next/server";
import { financeWorkbook } from "./workbook";

export const runtime = "nodejs";

// Downloads the Financials table — with exactly the filters currently
// applied on the page — as an .xlsx workbook (./workbook.ts).
export const GET = auditedRoute("export.finance", async function GET(request: Request) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const ip = getClientIp(request);
  if (!checkRateLimit(`admin-finance-export:${ip}`, 30)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  if (!process.env.POSTGRES_URL) {
    return NextResponse.json({ error: "Database is not configured" }, { status: 503 });
  }

  const url = new URL(request.url);
  const now = new Date();
  const [brand, clock] = await Promise.all([clubBrand(), clubClock()]);
  const { dateKey: today } = getClubToday(now, clock);
  const filters = parseFinanceFilters(Object.fromEntries(url.searchParams), today);
  const report = await loadFinanceReport(filters, today);
  const { buffer, filename } = await financeWorkbook(brand, report, filters, { origin: url.origin, today, now });

  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}, { stepUp: true });
