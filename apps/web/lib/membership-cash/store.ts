// Paying for a membership in cash (migration 0052, membership_cash_requests).
//
// A member asks, in the app, to join or to renew a one-time membership (the
// same plan or another one: a plan change) and to pay the club in cash. The
// ask is PENDING: no membership row, no place reserved, no access, until an
// owner or admin of the club confirms the cash was received
// (lib/membership-cash/confirm.ts makes the membership then, exactly as the
// admin console's "add a cash member" does) or rejects it. The member can
// withdraw it while it is pending (the row is deleted, as a join request).
//
// Rules of this file:
// - Every query names the club (`clubId`); row-level security narrows it
//   again under TENANT_SCOPE=enforce.
// - One open ask per person per club (the partial unique index): a second
//   is refused with already_pending, whichever request wins a race.
// - A decision is one UPDATE ... WHERE status = 'pending': it can't be made
//   twice. `release` puts a claimed ask back when the membership couldn't be
//   made (no room, the payment record failed), so nothing is lost.
//
// Takes a small `Db`, like lib/club-join/store.ts, so tests and scripts share it.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import { parseMembershipDay } from "../club-brand";
import type { MembershipDay } from "../constants";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };

export type Plan = "monthly" | "quarterly";
export type Day = MembershipDay;

export type CashRequest = {
  id: number;
  kind: "join" | "renew";
  plan: Plan;
  day: Day;
  amountCents: number;
  createdAt: string;
};
export type CashRequestRow = CashRequest & { playerId: number; renewalOf: number | null };

export type Result<T, C extends string> = { ok: true; value: T } | { ok: false; code: C };
const ok = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });
const err = <C extends string>(code: C): { ok: false; code: C } => ({ ok: false, code });

const COLUMNS = `r.id, r.kind, r.plan, r.day, r.amount_cents, r.created_at, r.player_id, r.renewal_of`;

function rowOf(r: Record<string, unknown>): CashRequestRow {
  return {
    id: Number(r.id),
    kind: r.kind === "renew" ? "renew" : "join",
    plan: r.plan === "quarterly" ? "quarterly" : "monthly",
    day: parseMembershipDay(r.day),
    amountCents: Number(r.amount_cents),
    createdAt: new Date(r.created_at as string).toISOString(),
    playerId: Number(r.player_id),
    renewalOf: r.renewal_of === null || r.renewal_of === undefined ? null : Number(r.renewal_of),
  };
}

/** What the app shows the member: the ask, without who asked. */
export function publicOf(r: CashRequestRow): CashRequest {
  return { id: r.id, kind: r.kind, plan: r.plan, day: r.day, amountCents: r.amountCents, createdAt: r.createdAt };
}

/** The member's open ask in this club, if any. Null on a database without migration 0052. */
export async function pendingFor(db: Db, clubId: number, playerId: number): Promise<CashRequestRow | null> {
  try {
    const { rows } = await db.query(`SELECT ${COLUMNS} FROM membership_cash_requests r WHERE r.tenant_id = $1 AND r.player_id = $2 AND r.status = 'pending'`, [clubId, playerId]);
    return rows[0] ? rowOf(rows[0]) : null;
  } catch (e) {
    if ((e as { code?: string })?.code === "42P01") return null;
    throw e;
  }
}

export type AskInput =
  | { kind: "join"; plan: Plan; day: Day; amountCents: number }
  | { kind: "renew"; plan: Plan; day: Day; amountCents: number; renewalOf: number };

/** Records an ask. The caller has checked the member may ask for it (lib/app-membership.ts). */
export async function ask(db: Db, clubId: number, playerId: number, input: AskInput): Promise<Result<CashRequestRow, "already_pending">> {
  const { rows } = await db.query(
    `INSERT INTO membership_cash_requests AS r (tenant_id, player_id, kind, plan, day, amount_cents, renewal_of)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (tenant_id, player_id) WHERE status = 'pending' DO NOTHING
     RETURNING ${COLUMNS}`,
    [clubId, playerId, input.kind, input.plan, input.day, input.amountCents, input.kind === "renew" ? input.renewalOf : null],
  );
  return rows[0] ? ok(rowOf(rows[0])) : err("already_pending");
}

/** Takes back the member's own open ask (deleted: nothing was paid, nothing is kept). */
export async function withdraw(db: Db, clubId: number, playerId: number): Promise<Result<CashRequestRow, "no_request">> {
  const { rows } = await db.query(`DELETE FROM membership_cash_requests r WHERE r.tenant_id = $1 AND r.player_id = $2 AND r.status = 'pending' RETURNING ${COLUMNS}`, [clubId, playerId]);
  return rows[0] ? ok(rowOf(rows[0])) : err("no_request");
}

export type AdminRow = CashRequest & { name: string };
export type AdminDetail = AdminRow & { playerId: number; email: string; renewalOf: number | null };

/** The asks waiting for cash, oldest first, of people with a live account. */
export async function listPending(db: Db, clubId: number): Promise<AdminDetail[]> {
  try {
    const { rows } = await db.query(
      `SELECT ${COLUMNS}, ${DISPLAY_NAME_SQL} AS name, p.email
         FROM membership_cash_requests r JOIN players p ON p.id = r.player_id AND p.deleted_at IS NULL
        WHERE r.tenant_id = $1 AND r.status = 'pending'
        ORDER BY r.created_at, r.id
        LIMIT 200`,
      [clubId],
    );
    return rows.map((r) => ({ ...publicOf(rowOf(r)), name: String(r.name ?? ""), playerId: Number(r.player_id), email: String(r.email ?? ""), renewalOf: rowOf(r).renewalOf }));
  } catch (e) {
    if ((e as { code?: string })?.code === "42P01") return [];
    throw e;
  }
}

/** The app's view of the list: display names only, never an email. */
export function adminViewOf(list: AdminDetail[]): { requests: AdminRow[] } {
  return { requests: list.map(({ id, kind, plan, day, amountCents, createdAt, name }) => ({ id, kind, plan, day, amountCents, createdAt, name })) };
}

/**
 * Claims one open ask for a decision (one statement: two admins can't both
 * decide it). `not_found`: no such ask in this club, or its person's account
 * is gone; `decided`: someone already did.
 */
export async function claim(db: Db, clubId: number, requestId: number, deciderId: number, decision: "confirm" | "reject"): Promise<Result<CashRequestRow, "not_found" | "decided">> {
  const { rows } = await db.query(
    `UPDATE membership_cash_requests r SET status = $4, decided_by = $3, decided_at = now()
      WHERE r.tenant_id = $1 AND r.id = $2 AND r.status = 'pending'
        AND EXISTS (SELECT 1 FROM players p WHERE p.id = r.player_id AND p.deleted_at IS NULL)
      RETURNING ${COLUMNS}`,
    [clubId, requestId, deciderId, decision === "confirm" ? "confirmed" : "rejected"],
  );
  if (rows[0]) return ok(rowOf(rows[0]));
  const seen = await db.query(`SELECT r.status FROM membership_cash_requests r JOIN players p ON p.id = r.player_id AND p.deleted_at IS NULL WHERE r.tenant_id = $1 AND r.id = $2`, [clubId, requestId]);
  return err(seen.rows[0] ? "decided" : "not_found");
}

/** Puts a claimed ask back to pending (the membership couldn't be made). */
export async function release(db: Db, clubId: number, requestId: number): Promise<void> {
  try {
    await db.query(`UPDATE membership_cash_requests SET status = 'pending', decided_by = NULL, decided_at = NULL, membership_id = NULL WHERE tenant_id = $1 AND id = $2`, [clubId, requestId]);
  } catch (e) {
    // The member asked again in the meantime (one open ask each): this one is closed instead, the new one waits.
    if ((e as { code?: string })?.code !== "23505") throw e;
    await db.query(`UPDATE membership_cash_requests SET status = 'rejected', membership_id = NULL WHERE tenant_id = $1 AND id = $2`, [clubId, requestId]);
  }
}

/** The membership a confirmed ask made. */
export async function setMembership(db: Db, clubId: number, requestId: number, membershipId: number): Promise<void> {
  await db.query(`UPDATE membership_cash_requests SET membership_id = $3 WHERE tenant_id = $1 AND id = $2 AND status = 'confirmed'`, [clubId, requestId, membershipId]);
}
