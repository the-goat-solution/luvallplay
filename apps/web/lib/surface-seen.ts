// Where members use their account: the website's members' pages or the
// players' app (the sunset plan's task T0.2). The cutover's 60% gate
// (lib/cutover-engine.ts) is measured with it, and the cutover report.
//
// One player_events row per person, per day, per place, and nothing else:
// the account, the day (the row's time) and the place:
//
//   web_profile   the website's /profile pages (app/profile/layout.tsx)
//   app_web       the players' app in a browser (app.luvallplay.com)
//   app_ios       the store app on an iPhone or iPad (capacitor://localhost)
//   app_android   the store app on Android (https://localhost)
//
// No page, no address, no device details. Kept 90 days (the housekeeping rule
// "surface_seen", lib/housekeeping.ts); deleted with the account like every
// player_events row. docs/store/data-map.json "account.where-used".
//
// Recording never throws and never holds up the request: each server
// instance remembers who it has already recorded today, so a person costs at
// most one statement per place per day per instance.
import { after } from "next/server";
import { sql } from "./database.ts";

export type Db = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;
};

export type Surface = "web_profile" | "app_web" | "app_ios" | "app_android";
export const SURFACE_EVENT = "surface_seen";
export const SURFACE_DAYS_KEPT = 90;
/** Recently active: seen anywhere (or signed in) within this many days. */
export const ACTIVE_DAYS = 30;

const STORE_IOS = "capacitor://localhost";
const STORE_ANDROID = "https://localhost";
const SITE_ORIGINS = ["https://luvallplay.com", "https://www.luvallplay.com"];

/**
 * The place a players' API call comes from, by its Origin: the store apps'
 * web views, else the app in a browser (`appOrigins`: the API's allow-list).
 * Null for the public site, for an origin not on the list, and for a call
 * without one (a script, a server).
 */
export function surfaceForOrigin(origin: string | null, appOrigins: readonly string[]): Surface | null {
  if (!origin) return null;
  if (origin === STORE_IOS) return "app_ios";
  if (origin === STORE_ANDROID) return "app_android";
  if (SITE_ORIGINS.includes(origin)) return null;
  return appOrigins.includes(origin) ? "app_web" : null;
}

/** The club's calendar day of `now` (YYYY-MM-DD). */
export function dayIn(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

// What this instance has recorded today, per club (MULTI_CLUB, Phase 3 step
// 11: a club served here other than the deployment's own counts its day in
// its own time zone, so it keeps its own memo; "" is the deployment's club,
// and the only one with the flag off).
const memos = new Map<string, { day: string; seen: Set<string> }>();

/** Forget what this instance has recorded (tests). */
export function forgetSurfaceMemo(): void {
  memos.clear();
}

/**
 * Records that `playerId` used `surface` today (in `timeZone`). Once per
 * person, place and day; true when a row was written. Never throws. `club`:
 * another club's request (MULTI_CLUB), remembered apart from the deployment's.
 */
export async function recordSurface(db: Db, playerId: number, surface: Surface, opts: { timeZone: string; now?: Date; club?: string }): Promise<boolean> {
  try {
    const now = opts.now ?? new Date();
    const day = dayIn(opts.timeZone, now);
    const memoKey = opts.club ?? "";
    let memo = memos.get(memoKey);
    if (!memo || memo.day !== day) {
      if (!memo && memos.size >= 1000) memos.clear();
      memo = { day, seen: new Set() };
      memos.set(memoKey, memo);
    }
    const key = `${playerId}:${surface}`;
    if (memo.seen.has(key)) return false;
    memo.seen.add(key);
    const res = await db.query(
      `INSERT INTO player_events (player_id, event, detail, created_at)
       SELECT $1, $2, $3, $4::timestamptz
       WHERE NOT EXISTS (
         SELECT 1 FROM player_events
         WHERE player_id = $1 AND event = $2 AND detail = $3
           AND (created_at AT TIME ZONE $5)::date = ($4::timestamptz AT TIME ZONE $5)::date
       );`,
      [playerId, SURFACE_EVENT, surface, now.toISOString(), opts.timeZone],
    );
    return (res.rowCount ?? 0) > 0;
  } catch (err) {
    console.error("[surface-seen] not recorded:", (err as Error)?.message ?? err);
    return false;
  }
}

/**
 * Starts recording after the response is sent (Next's after()), or right away
 * where there is no request (scripts, tests). Never throws.
 */
export function recordSurfaceLater(playerId: number, surface: Surface, timeZone: string, club?: string): void {
  const run = () => recordSurface(sql, playerId, surface, club ? { timeZone, club } : { timeZone });
  try {
    after(run);
  } catch {
    void run();
  }
}

// ── Reading it ───────────────────────────────────────────────────────────────

export const clubIdSql = (n: number) => `COALESCE(app_tenant_id(), (SELECT id FROM tenants WHERE slug = $${n}))`;

/** The club's members, as the cutover counts and emails them: an active membership of the club, an account not deleted. */
export const MEMBERS = (slugParam: number) => `
  SELECT p.id FROM players p
  JOIN club_members cm ON cm.user_id = p.id AND cm.status = 'active' AND cm.tenant_id = ${clubIdSql(slugParam)}
  WHERE p.deleted_at IS NULL`;

/** Seen in the app (any of its three places) since `$since`. */
export const IN_APP = (playerCol: string, sinceParam: number) => `EXISTS (
  SELECT 1 FROM player_events e WHERE e.player_id = ${playerCol} AND e.event = '${SURFACE_EVENT}'
    AND e.detail IN ('app_web', 'app_ios', 'app_android') AND e.created_at > $${sinceParam}::timestamptz)`;

/**
 * The club's recently active members (seen on the website's members' pages or
 * in the app, or signed in anywhere, within 30 days) and how many of them were
 * seen in the app within 30 days.
 */
export async function cutoverUsage(db: Db, clubSlug: string, now: Date = new Date()): Promise<{ active: number; inApp: number }> {
  const since = new Date(now.getTime() - ACTIVE_DAYS * 86_400_000).toISOString();
  const { rows } = await db.query(
    `WITH m AS (${MEMBERS(1)})
     SELECT
       count(*) FILTER (WHERE
         EXISTS (SELECT 1 FROM player_events e WHERE e.player_id = m.id AND e.event = '${SURFACE_EVENT}' AND e.created_at > $2::timestamptz)
         OR EXISTS (SELECT 1 FROM player_sessions s WHERE s.player_id = m.id AND s.last_seen_at > $2::timestamptz))::int AS active,
       count(*) FILTER (WHERE ${IN_APP("m.id", 2)})::int AS in_app
     FROM m;`,
    [clubSlug, since],
  );
  return { active: Number(rows[0]?.active ?? 0), inApp: Number(rows[0]?.in_app ?? 0) };
}
