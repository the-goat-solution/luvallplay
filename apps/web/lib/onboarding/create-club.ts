// Create: a new club's rows, from its saved answers (lane O).
//
// Three parts, each safe to run again:
//
//   1. the club itself (tenants, status 'setup') and the link from its
//      club_onboardings row, in ONE statement: both rows or neither. Platform
//      tables only.
//   2. the club's own rows (tenant_modules with every setting, the free plan
//      where the country and sport have one, the play days for the next eight
//      weeks), in one transaction on a connection that runs as the new club
//      (runAsClub in the app: under TENANT_SCOPE=enforce row-level security
//      lets it write that club's rows and no other's). Every statement also
//      names the club. ON CONFLICT DO NOTHING throughout.
//   3. the owner: an admin invite (role owner) through lib/admin-roles.ts,
//      applied at their first sign-in; an existing account gets the role at
//      once. Nothing is emailed here.
//
// The same columns the seeds write (scripts/db/seed-five-foxes.mjs writeClub).
// No extensionless relative imports: tests load this file directly.
import { buildClubRows, type ModuleInfo } from "@luvallplay/core/onboarding";
import type { Db, Onboarding } from "./store.ts";

export type CreateDeps = {
  /** Platform statements (tenants, club_onboardings): any connection. */
  db: Db;
  /** Runs `fn` on one connection that acts as the club `slug` (and releases it). */
  withClub: <T>(slug: string, fn: (client: Db) => Promise<T>) => Promise<T>;
  modules: readonly ModuleInfo[];
  /** The club's own date today, YYYY-MM-DD, in its time zone. */
  today: (timezone: string) => string;
  /** Makes `email` the club's owner (invite or grant). */
  inviteOwner: (slug: string, email: string) => Promise<"invited" | "granted" | "already">;
};

export type CreateResult =
  | { ok: true; tenantId: number; slug: string; createdNow: boolean; sessions: number; owner: "invited" | "granted" | "already" }
  | { ok: false; reason: "slug_taken" | "not_ready" | "abandoned" };

/** The SQL text of a club's time-of-day on a date, in its time zone (a timestamptz literal Postgres reads). */
const at = (date: string, hhmm: string, tz: string) => `${date} ${hhmm}:00 ${tz}`;

export async function createClub(deps: CreateDeps, o: Onboarding, theme: Record<string, unknown>): Promise<CreateResult> {
  if (o.status === "abandoned") return { ok: false, reason: "abandoned" };
  const d = o.draft;
  const rows = buildClubRows(d, deps.modules, { today: deps.today(d.club.timezone), theme });
  const t = rows.tenant;

  // 1. The club and the link, together.
  let tenantId = o.clubId;
  let createdNow = false;
  if (tenantId === null) {
    const { rows: r } = await deps.db.query(
      `WITH t AS (
         INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT $2, $3, $4, $5, $6, $7, $8, $9::text[], $10::text[], $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb
         WHERE EXISTS (SELECT 1 FROM club_onboardings WHERE id = $1 AND status = 'draft')
         ON CONFLICT (slug) DO NOTHING
         RETURNING id
       ), o AS (
         UPDATE club_onboardings SET status = 'created', club_id = (SELECT id FROM t), step = 4, updated_at = now()
         WHERE id = $1 AND status = 'draft' AND EXISTS (SELECT 1 FROM t)
         RETURNING club_id
       )
       SELECT (SELECT id FROM t) AS tenant_id, (SELECT club_id FROM o) AS linked`,
      [o.id, t.slug, t.name, t.status, t.country, t.region, t.timezone, t.currency, t.languages, t.sports, t.payment_mode, t.incorporated, t.stripe_status,
        t.bank_details === null ? null : JSON.stringify(t.bank_details), JSON.stringify(t.theme), JSON.stringify(t.terms)],
    );
    if (r[0]?.tenant_id === null || r[0]?.tenant_id === undefined) {
      // Pressed twice at once: the other press made it. Anything else: the address is someone else's.
      const again = await deps.db.query(`SELECT club_id FROM club_onboardings WHERE id = $1 AND status = 'created'`, [o.id]);
      if (!again.rows[0]) return { ok: false, reason: "slug_taken" };
      tenantId = Number(again.rows[0].club_id);
    } else {
      tenantId = Number(r[0].tenant_id);
      createdNow = true;
    }
  }
  const { rows: found } = await deps.db.query(`SELECT slug, timezone FROM tenants WHERE id = $1`, [tenantId]);
  if (!found[0]) return { ok: false, reason: "not_ready" };
  const slug = String(found[0].slug);
  const tz = String(found[0].timezone);

  // 2. The club's own rows, as the club.
  const sessions = await deps.withClub(slug, async (c) => {
    await c.query("BEGIN");
    try {
      // Two presses at once wait for each other here.
      await c.query(`SELECT pg_advisory_xact_lock(hashtext('club-onboarding'), $1::int)`, [tenantId]);
      for (const m of rows.modules) {
        await c.query(
          `INSERT INTO tenant_modules (tenant_id, module_id, enabled, settings, enabled_at, updated_at)
           VALUES ($1, $2, $3, $4::jsonb, CASE WHEN $3 THEN now() END, now())
           ON CONFLICT (tenant_id, module_id) DO NOTHING`,
          [tenantId, m.module_id, m.enabled, JSON.stringify(m.settings)],
        );
      }
      // The country and sport's free plan, where Luvallplay has one (no plan reads as the free tier anyway).
      await c.query(
        `INSERT INTO club_plans (tenant_id, plan_id, status, note)
         SELECT $1, p.id, 'active', 'Started from the platform console'
         FROM plans p WHERE p.country = $2 AND p.sport = $3 AND p.price_minor = 0
         ORDER BY p.id LIMIT 1
         ON CONFLICT DO NOTHING`,
        [tenantId, t.country, t.sports[0]],
      );
      let made = 0;
      for (const s of rows.sessions) {
        const r = await c.query(
          `INSERT INTO sessions (tenant_id, date, max_spots, booked_spots, courts, calendar_summary, event_start_time, event_end_time, event_location)
           VALUES ($1, $2, $3, 0, $4, $5, $6::timestamptz, $7::timestamptz, $8)
           ON CONFLICT (tenant_id, date) DO NOTHING RETURNING date`,
          [tenantId, s.date, s.max_spots, s.courts, null, at(s.date, s.start, tz), at(s.date, s.end, tz), s.venue || null],
        );
        made += r.rows.length;
      }
      await c.query("COMMIT");
      return made;
    } catch (err) {
      await c.query("ROLLBACK").catch(() => {});
      throw err;
    }
  });

  // 3. The owner (an invite or the role; never an email).
  const owner = await deps.inviteOwner(slug, d.owner.email);
  return { ok: true, tenantId, slug, createdNow, sessions, owner };
}

/** Whether every part of the club exists (a Create that stopped half way is pressed again to finish). */
export async function clubComplete(db: Db, tenantId: number, moduleCount: number): Promise<boolean> {
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM tenant_modules WHERE tenant_id = $1`, [tenantId]);
  return Number(rows[0]?.n) >= moduleCount;
}
