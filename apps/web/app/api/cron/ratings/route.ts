import { arenaTable } from "@/lib/app-ratings";
import { cronAuthorized } from "@/lib/cron";
import { sql } from "@/lib/database";
import { ledgerGroups, rebuildRatings, type Rebuild } from "@/lib/ratings/job";
import { syncClubLedger } from "@/lib/ratings/ledger";
import { cronStatus, forEachClub } from "@/lib/tenant-context";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const PATH = "/api/cron/ratings";

// Skill ratings, nightly (build sheet item 2.1, module `ratings`): each club
// that has the module on brings its verified games into the ledger, in its own
// context; then every sport and discipline in the ledger is rebuilt, which
// freezes the weeks that are due and catches anything a refresh after a
// result missed. Both stages are idempotent: a second run writes nothing. No
// notice is sent (docs/NOTIFICATIONS.md, "Skill ratings").
export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!process.env.POSTGRES_URL) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  const clubs = await forEachClub(sql, PATH, async (club) => {
    const id = (await sql.query(`SELECT id FROM tenants WHERE slug = $1`, [club])).rows[0]?.id;
    return id === undefined ? { skipped: "unknown club" } : syncClubLedger(sql, Number(id), { arenaTable: arenaTable() });
  });

  const rebuilt: (Rebuild | { sport: string; discipline: string; error: string })[] = [];
  let failed = false;
  for (const g of await ledgerGroups(sql)) {
    try {
      rebuilt.push(await rebuildRatings(sql, g.sport, g.discipline));
    } catch (err) {
      failed = true;
      console.error(`[cron] ${PATH} rebuild failed for ${g.sport} ${g.discipline}:`, err);
      rebuilt.push({ ...g, error: String((err as Error)?.message ?? err).slice(0, 200) });
    }
  }
  const status = failed ? 500 : cronStatus(clubs);
  return NextResponse.json({ clubs, rebuilt }, { status });
}
