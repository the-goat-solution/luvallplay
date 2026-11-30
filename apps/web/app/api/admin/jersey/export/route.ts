import { clubBrand, clubClock } from "@/lib/club";
import { NextResponse } from "next/server";
import { getClubToday } from "@/lib/dates";
import { listJerseyRegistrations } from "@/lib/jersey-db";
import { checkRateLimit, getClientIp, isAdminRequest } from "@/lib/security";
import { auditedRoute } from "@/lib/admin-audit";
import { jerseyWorkbook } from "./workbook";

export const runtime = "nodejs";

// Downloads the jersey registrations as a workbook (./workbook.ts).
// ?filter=paid|unpaid narrows the Registrations sheet.
export const GET = auditedRoute("export.jersey", async function GET(request: Request) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!checkRateLimit(`admin-jersey-export:${getClientIp(request)}`, 30)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  if (!process.env.POSTGRES_URL) {
    return NextResponse.json({ error: "Database is not configured" }, { status: 503 });
  }

  const filter = new URL(request.url).searchParams.get("filter");
  const now = new Date();
  const [all, brand, clock] = await Promise.all([listJerseyRegistrations(), clubBrand(), clubClock()]);
  const { buffer, filename } = await jerseyWorkbook(brand, all, filter, getClubToday(now, clock).dateKey, now);
  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}, { stepUp: true });
