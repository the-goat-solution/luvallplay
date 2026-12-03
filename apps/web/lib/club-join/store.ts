// Joining a club (build sheet item 1.2; tenants.privacy and club_join_requests
// from migration 0044). The rules are packages/core/src/club-join.ts; this
// file reads and writes the rows and asks the rules every time.
//
// Rules of this file:
// - Every query names the club (`clubId`, the deployment's club the API
//   wrapper checked), and row-level security narrows it again under
//   TENANT_SCOPE=enforce.
// - A member is an active club_members row of a live account, or a club role
//   (owner, admin, coach): the same test the polls use, plus the roles,
//   which club_roles still holds (lib/tenant-members.ts).
// - Owners and admins decide (the caller asks packages/auth's isClubAdmin,
//   which also lets a platform admin in). Nobody else reads the requests.
// - The privacy level is read through to_jsonb(t), so the app answers
//   "public" (today's behaviour) on a database that hasn't had 0044 yet.
// - Writes are one statement each: a request can't be decided twice, and
//   approving adds the member in the same statement.
//
// Takes a small `Db`, like lib/polls/store.ts, so tests and scripts share it.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import {
  JOIN_LIMITS,
  checkDecide,
  checkJoin,
  checkJoinRequest,
  isInviteCodeShape,
  joinAction,
  privacyOf,
  type ClubPrivacy,
  type JoinAction,
  type Joiner,
} from "@luvallplay/core/club-join";
import { notSuspendedSql } from "../moderation/suspensions.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };

export type Result<T, C extends string> = { ok: true; value: T } | { ok: false; code: C };
const ok = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });
const err = <C extends string>(code: C): { ok: false; code: C } => ({ ok: false, code });

/** The club as the API wrapper resolved it. */
export type Club = { id: number; slug: string };

export type JoinState = {
  privacy: ClubPrivacy;
  action: JoinAction;
  request: { message: string | null; createdAt: string } | null;
  canManage: boolean;
};

export type AdminView = {
  privacy: ClubPrivacy;
  invitePath: string;
  requests: { id: number; name: string; message: string | null; createdAt: string }[];
};

const iso = (v: unknown): string => new Date(v as string).toISOString();

/** Whether `given` is the club's invite code. Constant time; a malformed or missing code is never one. */
export function inviteMatches(given: unknown, stored: unknown): boolean {
  if (!isInviteCodeShape(given) || typeof stored !== "string" || stored.length !== given.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(stored));
}

/** A new invite code: 16 random bytes, base64url (22 characters). */
export function newInviteCode(): string {
  const code = randomBytes(16).toString("base64url");
  if (code.length !== JOIN_LIMITS.inviteCodeLength) throw new Error("invite code length");
  return code;
}

/** The app's path of the club's invite link. */
export function invitePathOf(slug: string, code: string | null): string {
  return code ? `/c/${slug}?invite=${code}` : `/c/${slug}`;
}

type Stand = { privacy: ClubPrivacy; inviteCode: string | null; joiner: Joiner; request: JoinState["request"]; exists: boolean };

/** Where this person stands with the club. */
export async function standing(db: Db, club: Club, playerId: number): Promise<Stand> {
  const { rows } = await db.query(
    `SELECT to_jsonb(t) ->> 'privacy' AS privacy, to_jsonb(t) ->> 'invite_code' AS invite_code,
            p.id IS NOT NULL AS live,
            cm.status AS member_status,
            EXISTS (SELECT 1 FROM club_roles r WHERE r.tenant_id = t.id AND r.player_id = $2) AS has_role,
            (p.id IS NOT NULL AND NOT ${notSuspendedSql("p.id", "social")}) AS suspended,
            jr.message, jr.created_at,
            (SELECT max(d.decided_at) FROM club_join_requests d WHERE d.tenant_id = t.id AND d.player_id = $2 AND d.status = 'declined') AS declined_at
       FROM tenants t
       LEFT JOIN players p ON p.id = $2 AND p.deleted_at IS NULL
       LEFT JOIN club_members cm ON cm.tenant_id = t.id AND cm.user_id = $2
       LEFT JOIN club_join_requests jr ON jr.tenant_id = t.id AND jr.player_id = $2 AND jr.status = 'pending'
      WHERE t.id = $1`,
    [club.id, playerId],
  );
  const r = rows[0];
  if (!r) return { privacy: "public", inviteCode: null, joiner: { member: false, disabled: false, suspended: true, pending: false }, request: null, exists: false };
  const live = r.live === true;
  const pending = r.created_at !== null && r.created_at !== undefined;
  return {
    privacy: privacyOf(r.privacy),
    inviteCode: typeof r.invite_code === "string" ? r.invite_code : null,
    joiner: {
      member: live && (r.member_status === "active" || r.has_role === true),
      disabled: r.member_status === "disabled",
      // A deleted account can't join either.
      suspended: !live || r.suspended === true,
      pending,
      declinedAt: r.declined_at ? iso(r.declined_at) : null,
    },
    request: pending ? { message: (r.message as string | null) ?? null, createdAt: iso(r.created_at) } : null,
    exists: true,
  };
}

function stateOf(s: Stand, invited: boolean, canManage: boolean): JoinState {
  const action = joinAction(s.privacy, s.joiner, invited);
  return { privacy: s.privacy, action, request: action === "pending" ? s.request : null, canManage };
}

/** What the club's invite shows this person. */
export async function joinState(db: Db, club: Club, playerId: number, invite: unknown, canManage: boolean): Promise<JoinState> {
  const s = await standing(db, club, playerId);
  return stateOf(s, inviteMatches(invite, s.inviteCode), canManage);
}

export type JoinOutcome = { state: JoinState; joined: boolean; requestId: number | null };
export type JoinCode = "already_member" | "blocked" | "invite_only" | "request_only" | "already_pending" | "too_soon" | "message_too_long" | "not_requestable";

/**
 * Join straight away (a public club, or any club with its invite code), or
 * ask to join a request club. `joined` and `requestId` say which happened,
 * for the notices (lib/club-join/notify.ts).
 */
export async function joinOrAsk(
  db: Db,
  club: Club,
  playerId: number,
  input: { invite?: unknown; message?: unknown },
  canManage: boolean,
  now = new Date(),
): Promise<Result<JoinOutcome, JoinCode>> {
  const s = await standing(db, club, playerId);
  if (!s.exists) return err("blocked");
  const invited = inviteMatches(input.invite, s.inviteCode);
  const join = checkJoin(s.privacy, s.joiner, invited);
  if (join.ok) {
    await db.query(
      `WITH m AS (
         INSERT INTO club_members (tenant_id, user_id, role, status, joined_at, leaderboard_visible)
         SELECT $1, p.id, 'member', 'active', now(), p.leaderboard_visible FROM players p WHERE p.id = $2 AND p.deleted_at IS NULL
         ON CONFLICT (tenant_id, user_id) DO NOTHING
         RETURNING user_id
       )
       DELETE FROM club_join_requests WHERE tenant_id = $1 AND player_id = $2 AND status = 'pending'`,
      [club.id, playerId],
    );
    const after = await standing(db, club, playerId);
    return ok({ state: stateOf(after, invited, canManage), joined: after.joiner.member, requestId: null });
  }
  if (join.code !== "request_only") return err(join.code);
  const check = checkJoinRequest(s.privacy, s.joiner, input.message, now);
  if (!check.ok) return err(check.code);
  const { rows } = await db.query(
    `INSERT INTO club_join_requests (tenant_id, player_id, message) VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, player_id) WHERE status = 'pending' DO NOTHING
     RETURNING id`,
    [club.id, playerId, check.message],
  );
  if (!rows[0]) return err("already_pending");
  const after = await standing(db, club, playerId);
  return ok({ state: stateOf(after, false, canManage), joined: false, requestId: Number(rows[0].id) });
}

/** Takes back the person's own open request (deleted: nothing of it is kept). */
export async function withdraw(db: Db, club: Club, playerId: number, canManage: boolean): Promise<Result<JoinState, "no_request">> {
  const { rows } = await db.query(`DELETE FROM club_join_requests WHERE tenant_id = $1 AND player_id = $2 AND status = 'pending' RETURNING id`, [club.id, playerId]);
  if (!rows[0]) return err("no_request");
  return ok(stateOf(await standing(db, club, playerId), false, canManage));
}

/** The level, the invite link and the open requests of people who can still join, oldest first. */
export async function adminView(db: Db, club: Club): Promise<AdminView> {
  const [t, list] = await Promise.all([
    db.query(`SELECT to_jsonb(t) ->> 'privacy' AS privacy, to_jsonb(t) ->> 'invite_code' AS invite_code FROM tenants t WHERE t.id = $1`, [club.id]),
    db.query(
      `SELECT jr.id, jr.message, jr.created_at, ${DISPLAY_NAME_SQL} AS name
         FROM club_join_requests jr JOIN players p ON p.id = jr.player_id AND p.deleted_at IS NULL
        WHERE jr.tenant_id = $1 AND jr.status = 'pending' AND ${notSuspendedSql("p.id", "social")}
        ORDER BY jr.created_at, jr.id
        LIMIT 200`,
      [club.id],
    ),
  ]);
  const row = t.rows[0] ?? {};
  return {
    privacy: privacyOf(row.privacy),
    invitePath: invitePathOf(club.slug, typeof row.invite_code === "string" ? row.invite_code : null),
    requests: list.rows.map((r) => ({ id: Number(r.id), name: String(r.name ?? ""), message: (r.message as string | null) ?? null, createdAt: iso(r.created_at) })),
  };
}

export type Decided = { view: AdminView; playerId: number; approved: boolean };

/**
 * An owner's or admin's decision on one open request. Approving makes the
 * person a member in the same statement. A request of someone who can no
 * longer join (deleted, suspended, switched off by the club) is not found.
 */
export async function decide(
  db: Db,
  club: Club,
  deciderId: number,
  role: string | null,
  requestId: number,
  decision: "approve" | "decline",
): Promise<Result<Decided, "forbidden" | "not_found" | "decided">> {
  const { rows } = await db.query(
    `SELECT jr.status, jr.player_id,
            (p.id IS NOT NULL AND ${notSuspendedSql("p.id", "social")}
             AND NOT EXISTS (SELECT 1 FROM club_members cm WHERE cm.tenant_id = jr.tenant_id AND cm.user_id = jr.player_id AND cm.status = 'disabled')) AS can_join
       FROM club_join_requests jr LEFT JOIN players p ON p.id = jr.player_id AND p.deleted_at IS NULL
      WHERE jr.tenant_id = $1 AND jr.id = $2`,
    [club.id, requestId],
  );
  const r = rows[0];
  const status = r && (r.status !== "pending" || r.can_join === true) ? (r.status as "pending" | "approved" | "declined") : null;
  const check = checkDecide(role, status);
  if (!check.ok) return err(check.code);
  const playerId = Number(r!.player_id);
  const approved = decision === "approve";
  const done = await db.query(
    `WITH d AS (
       UPDATE club_join_requests SET status = $3, decided_by = $4, decided_at = now()
        WHERE tenant_id = $1 AND id = $2 AND status = 'pending'
        RETURNING player_id
     ), m AS (
       INSERT INTO club_members (tenant_id, user_id, role, status, joined_at, leaderboard_visible)
       SELECT $1, p.id, 'member', 'active', now(), p.leaderboard_visible FROM d JOIN players p ON p.id = d.player_id
        WHERE $3 = 'approved'
       ON CONFLICT (tenant_id, user_id) DO NOTHING
       RETURNING user_id
     )
     SELECT player_id FROM d`,
    [club.id, requestId, approved ? "approved" : "declined", deciderId],
  );
  if (!done.rows[0]) return err("decided");
  return ok({ view: await adminView(db, club), playerId, approved });
}

/**
 * An owner or admin sets the level and/or asks for a new invite link. A
 * club made request or private gets a code the first time; a new link
 * replaces the code, so the old link stops letting anyone in.
 */
export async function setJoinSettings(
  db: Db,
  club: Club,
  role: string | null,
  input: { privacy?: ClubPrivacy; newInviteLink?: boolean },
): Promise<Result<AdminView, "forbidden">> {
  if (role !== "owner" && role !== "admin") return err("forbidden");
  await db.query(
    `UPDATE tenants SET
       privacy = COALESCE($2, privacy),
       invite_code = CASE WHEN $3::boolean OR (invite_code IS NULL AND COALESCE($2, privacy) <> 'public') THEN $4 ELSE invite_code END,
       updated_at = now()
     WHERE id = $1`,
    [club.id, input.privacy ?? null, input.newInviteLink === true, newInviteCode()],
  );
  return ok(await adminView(db, club));
}

/**
 * Whether this person may use the club's own endpoints: every club that is
 * public (today's behaviour, nothing read beyond the level), else its
 * members, the people holding a club role and platform admins.
 */
export async function mayUseClub(db: Db, clubId: number, playerId: number): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT (EXISTS (SELECT 1 FROM club_members cm JOIN players p ON p.id = cm.user_id AND p.deleted_at IS NULL
                     WHERE cm.tenant_id = $1 AND cm.user_id = $2 AND cm.status = 'active')
          OR EXISTS (SELECT 1 FROM club_roles r WHERE r.tenant_id = $1 AND r.player_id = $2)
          OR EXISTS (SELECT 1 FROM platform_admins a WHERE a.player_id = $2)) AS ok`,
    [clubId, playerId],
  );
  return rows[0]?.ok === true;
}

/** The club's level (public on a database without migration 0044). */
export async function privacyOfClub(db: Db, clubId: number): Promise<ClubPrivacy> {
  const { rows } = await db.query(`SELECT to_jsonb(t) ->> 'privacy' AS privacy FROM tenants t WHERE t.id = $1`, [clubId]);
  return privacyOf(rows[0]?.privacy);
}
