// The players from a club's spreadsheet, into that club (lane O; design in
// docs/superpowers/plans/2026-12-02-club-onboarding.md §3).
//
// Idempotent by email: importing the same rows twice changes nothing the
// second time. For each row:
//
//   players       the account with that address, made when there is none
//                 (created_via 'member_import', so the club's own Players page
//                 offers "Send welcome emails" for it). An existing account is
//                 never overwritten: only an empty first or last name is
//                 filled; its phone is left alone. A deleted account's
//                 address is skipped.
//   club_members  a member of THIS club (nothing if already in it; an
//                 existing role is untouched).
//   memberships   one per (club, email, plan, start), when the club has
//                 memberships and the row has one: active while its end date
//                 hasn't passed, expired after. Never recurring (no card).
//
// Set-based: one statement per table for the whole file, in one transaction
// on a connection that acts as the club (row-level security under enforce).
// Nothing is sent: no email, text or push, and nothing is queued.
// No extensionless relative imports: tests load this file directly.
import type { ImportRow } from "@luvallplay/core/onboarding";
import type { Db } from "./store.ts";

export type ImportResult = {
  rows: number;
  newAccounts: number;
  joined: number;
  memberships: number;
  /** Lines skipped here (a deleted account's address), with the message key. */
  skipped: { line: number; problems: string[] }[];
  /** The new accounts with a phone number (the caller seals them after the commit). */
  newWithPhone: number[];
};

export async function importPlayers(c: Db, tenantId: number, rows: readonly ImportRow[], today: string): Promise<ImportResult> {
  if (!Number.isInteger(tenantId) || tenantId <= 0) throw new Error("importPlayers: no club");
  const emails = rows.map((r) => r.email);
  await c.query("BEGIN");
  try {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('club-import'), $1::int)`, [tenantId]);
    const { rows: deleted } = await c.query(`SELECT email FROM players WHERE email = ANY($1::text[]) AND deleted_at IS NOT NULL`, [emails]);
    const gone = new Set(deleted.map((r) => String(r.email)));
    const live = rows.filter((r) => !gone.has(r.email));
    const skipped = rows.filter((r) => gone.has(r.email)).map((r) => ({ line: r.line, problems: ["row_deleted_account"] }));
    const col = <K extends keyof ImportRow>(k: K) => live.map((r) => r[k]);

    const made = await c.query(
      `INSERT INTO players (email, first_name, last_name, phone, phone_e164, created_via)
       SELECT v.email, v.first, v.last, v.phone, v.e164, 'member_import'
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) AS v(email, first, last, phone, e164)
       ON CONFLICT (email) DO NOTHING
       RETURNING id, phone_e164`,
      [col("email"), col("firstName"), col("lastName"), col("phone"), col("phoneE164")],
    );
    // An existing account keeps everything it has; only a missing name is filled.
    await c.query(
      `UPDATE players p SET
         first_name = CASE WHEN p.first_name = '' THEN v.first ELSE p.first_name END,
         last_name = CASE WHEN p.last_name = '' THEN v.last ELSE p.last_name END
       FROM unnest($1::text[], $2::text[], $3::text[]) AS v(email, first, last)
       WHERE p.email = v.email AND p.deleted_at IS NULL
         AND ((p.first_name = '' AND v.first <> '') OR (p.last_name = '' AND v.last <> ''))`,
      [col("email"), col("firstName"), col("lastName")],
    );
    const joined = await c.query(
      `INSERT INTO club_members (tenant_id, user_id, role, status, leaderboard_visible)
       SELECT $1, p.id, 'member', 'active', p.leaderboard_visible
       FROM players p WHERE p.email = ANY($2::text[]) AND p.deleted_at IS NULL
       ON CONFLICT (tenant_id, user_id) DO NOTHING
       RETURNING user_id`,
      [tenantId, col("email")],
    );
    const withMembership = live.filter((r) => r.membership);
    const m = withMembership.map((r) => r.membership!);
    const memberships = withMembership.length
      ? await c.query(
          `INSERT INTO memberships (tenant_id, email, plan, first_name, last_name, phone, period_start, period_end, status, day, recurring)
           SELECT $1, v.email, v.plan, NULLIF(v.first, ''), NULLIF(v.last, ''), v.phone, v.start::date, v.end_date::date,
                  CASE WHEN v.end_date::date >= $2::date THEN 'active' ELSE 'expired' END, v.day, false
           FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[])
                AS v(email, plan, first, last, phone, start, end_date, day)
           WHERE NOT EXISTS (
             SELECT 1 FROM memberships x
             WHERE x.tenant_id = $1 AND lower(trim(x.email)) = v.email AND x.plan = v.plan AND x.period_start = v.start::date)
           RETURNING id`,
          [
            tenantId,
            today,
            withMembership.map((r) => r.email),
            m.map((x) => x.plan),
            withMembership.map((r) => r.firstName),
            withMembership.map((r) => r.lastName),
            withMembership.map((r) => r.phone),
            m.map((x) => x.start),
            m.map((x) => x.end),
            m.map((x) => x.day),
          ],
        )
      : { rows: [] };
    await c.query("COMMIT");
    return {
      rows: rows.length,
      newAccounts: made.rows.length,
      joined: joined.rows.length,
      memberships: memberships.rows.length,
      skipped,
      newWithPhone: made.rows.filter((r) => r.phone_e164).map((r) => Number(r.id)),
    };
  } catch (err) {
    await c.query("ROLLBACK").catch(() => {});
    throw err;
  }
}
