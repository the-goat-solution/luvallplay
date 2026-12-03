// Admin access by player account (build plan §2.4).
//
// Roles live on the player's own account: club_roles (owner | admin | coach)
// for Three Wolves, and platform_admins for Luvallplay staff (the same rights
// for every club, plus Platform → Admins). The tables are created by the
// reviewed migration scripts/migrations/2026-11-phase1-admin-roles.sql, never
// at request time.
//
// Everything here takes a small `Db` (anything with `query(text, params)`),
// so the app (@vercel/postgres), the grant script and the tests (node-postgres)
// share one implementation. No extensionless relative imports: the grant
// script loads this file directly with Node.
//
// Guardrails, all enforced here rather than in the UI:
// - only owners and platform admins manage admins;
// - the last owner can't be removed or demoted (one statement, owner rows
//   locked, so two owners demoting each other at once can't both win);
// - every change writes an audit row;
// - the store review account (lib/review-signin.ts) never holds a role: it
//   can't be granted one, and any row it has anyway gives no access.

import crypto from "node:crypto";

export type Db = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;
};

// The pure rules (roles, which pages each role opens, step-up freshness)
// moved to @luvallplay/auth in Phase 2. Re-exported so imports stay put.
import {
  type Access,
  type ClubRole,
  canManageAdmins,
  isClubRole,
  NO_ACCESS,
  normalizeEmail,
} from "@luvallplay/auth";
import { defaultTenantSlug, mirrorClubMember } from "./tenant-members.ts";
import { isReviewAccountEmail } from "./review-signin.ts";
import { AUDIT_PAGE_SIZE, type AuditFilter } from "./admin-audit-filter.ts";
import { CLUB_TIME_ZONE } from "./constants.ts";

// Roles, invites and the audit log belong to a club (audit C6). Every
// statement here names the club itself, whatever TENANT_SCOPE says: an
// account can hold a role in more than one club, and a role in one club must
// never open another club's admin. The club is the one the connection is
// scoped to (TENANT_SCOPE=enforce), else this deployment's (TENANT_SLUG);
// never "every club", as an unscoped statement was. The argument is the
// slug's parameter number.
const club = (n: number) => `COALESCE(app_tenant_id(), (SELECT id FROM tenants WHERE slug = $${n}))`;
export {
  CLUB_ROLES,
  type ClubRole,
  isClubRole,
  STEP_UP_MAX_AGE_MS,
  type Access,
  NO_ACCESS,
  normalizeEmail,
  hasAdminAccess,
  isClubAdmin,
  canManageAdmins,
  adminPathAllowed,
  adminApiAllowed,
  isStepUpFresh,
} from "@luvallplay/auth";

/** The native app's "Club admin" handoff link. */
export const HANDOFF_TTL_SECONDS = 60;

export type Actor =
  | { kind: "player"; playerId: number; access: Access }
  | { kind: "script" };


function isMissingTable(err: unknown): boolean {
  return (err as { code?: string })?.code === "42P01";
}

// ---------------------------------------------------------------------------
// Reading access
// ---------------------------------------------------------------------------

/**
 * The player's admin access. A pending invite for their email is applied
 * here, so it takes effect the first time they sign in, whichever way they
 * sign in. Missing tables (migration not run yet) mean no access, never an
 * error.
 */
export async function getAccess(db: Db, playerId: number, email?: string | null): Promise<Access> {
  try {
    // The store review account never gets admin, whatever rows say (lib/review-signin.ts).
    if (isReviewAccountEmail(email)) return NO_ACCESS;
    // Phase 3: club_roles stays the source; club_members mirrors it.
    if (email && (await acceptPendingInvite(db, playerId, email))) await mirrorClubMember(db, playerId);
    const { rows } = await db.query(
      `SELECT p.email,
         (SELECT r.role FROM club_roles r WHERE r.player_id = p.id AND r.tenant_id = ${club(2)}) AS role,
         EXISTS (SELECT 1 FROM platform_admins a WHERE a.player_id = p.id) AS platform
       FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL;`,
      [playerId, defaultTenantSlug()],
    );
    const row = rows[0];
    if (!row || isReviewAccountEmail(row.email as string | null)) return NO_ACCESS;
    return { role: isClubRole(row.role) ? row.role : null, platformAdmin: row.platform === true };
  } catch (err) {
    if (isMissingTable(err)) return NO_ACCESS;
    throw err;
  }
}

/** True when an invite was applied (the caller mirrors the new role). */
async function acceptPendingInvite(db: Db, playerId: number, rawEmail: string): Promise<boolean> {
  const email = normalizeEmail(rawEmail);
  const { rows } = await db.query(
    `WITH inv AS (
       UPDATE admin_invites SET accepted_at = NOW(), accepted_player_id = $1
       WHERE email = $2 AND accepted_at IS NULL AND revoked_at IS NULL AND tenant_id = ${club(3)}
       RETURNING id, role, invited_by, tenant_id
     ), granted AS (
       INSERT INTO club_roles (tenant_id, player_id, role, granted_by)
       SELECT tenant_id, $1, role, invited_by FROM inv
       ON CONFLICT (tenant_id, player_id) DO NOTHING
       RETURNING role
     )
     SELECT inv.id, inv.role, inv.invited_by, (SELECT count(*) FROM granted)::int AS granted FROM inv;`,
    [playerId, email, defaultTenantSlug()],
  );
  const inv = rows[0];
  if (!inv) return false;
  await writeAudit(db, {
    actorPlayerId: playerId,
    actorKind: "system",
    action: "admin.invite_accepted",
    target: `player:${playerId}`,
    meta: { inviteId: inv.id, role: inv.role, invitedBy: inv.invited_by, applied: inv.granted === 1 },
  });
  return true;
}

export type AdminRow = {
  playerId: number;
  name: string;
  email: string;
  role: ClubRole | null;
  platformAdmin: boolean;
  grantedAt: string | null;
};

export type InviteRow = { id: number; email: string; role: ClubRole; createdAt: string };

export async function listAdmins(db: Db): Promise<{ admins: AdminRow[]; invites: InviteRow[] }> {
  const { rows } = await db.query(
    `SELECT p.id, p.first_name, p.last_name, p.email, r.role, (a.player_id IS NOT NULL) AS platform,
            coalesce(r.granted_at, a.granted_at) AS granted_at
     FROM players p
     LEFT JOIN club_roles r ON r.player_id = p.id AND r.tenant_id = ${club(1)}
     LEFT JOIN platform_admins a ON a.player_id = p.id
     WHERE p.deleted_at IS NULL AND (r.player_id IS NOT NULL OR a.player_id IS NOT NULL)
     ORDER BY CASE r.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'coach' THEN 2 ELSE 3 END, lower(p.first_name), p.id;`,
    [defaultTenantSlug()],
  );
  const invites = await db.query(
    `SELECT id, email, role, created_at FROM admin_invites
     WHERE accepted_at IS NULL AND revoked_at IS NULL AND tenant_id = ${club(1)} ORDER BY created_at;`,
    [defaultTenantSlug()],
  );
  return {
    admins: rows.map((r) => ({
      playerId: Number(r.id),
      name: `${String(r.first_name ?? "")} ${String(r.last_name ?? "")}`.trim(),
      email: String(r.email),
      role: isClubRole(r.role) ? r.role : null,
      platformAdmin: r.platform === true,
      grantedAt: r.granted_at ? new Date(r.granted_at as string).toISOString() : null,
    })),
    invites: invites.rows.map((r) => ({
      id: Number(r.id),
      email: String(r.email),
      role: r.role as ClubRole,
      createdAt: new Date(r.created_at as string).toISOString(),
    })),
  };
}

/** Live owners' emails, for "an admin was added" notices. */
export async function ownerEmails(db: Db): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT p.email FROM club_roles r JOIN players p ON p.id = r.player_id
     WHERE r.role = 'owner' AND r.tenant_id = ${club(1)} AND p.deleted_at IS NULL ORDER BY p.id;`,
    [defaultTenantSlug()],
  );
  return rows.map((r) => String(r.email));
}

/**
 * True when this player is the only live owner of a club (account deletion
 * checks it). The account is the person's in every club, so this asks about
 * every club they own, not only this deployment's.
 */
export async function isLastOwner(db: Db, playerId: number): Promise<boolean> {
  try {
    const { rows } = await db.query(
      `SELECT EXISTS (
         SELECT 1 FROM club_roles mine
         WHERE mine.player_id = $1 AND mine.role = 'owner'
           AND NOT EXISTS (
             SELECT 1 FROM club_roles r JOIN players p ON p.id = r.player_id
             WHERE r.tenant_id = mine.tenant_id AND r.role = 'owner' AND p.deleted_at IS NULL AND r.player_id <> $1)
       ) AS last;`,
      [playerId],
    );
    return rows[0]?.last === true;
  } catch (err) {
    if (isMissingTable(err)) return false;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Changing roles
// ---------------------------------------------------------------------------

export type RoleErrorCode = "forbidden" | "last_owner" | "invalid_role" | "invalid_email" | "not_found" | "self" | "review_account";

export class RoleError extends Error {
  code: RoleErrorCode;
  constructor(code: RoleErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

function actorFields(actor: Actor): { actorPlayerId: number | null; actorKind: AuditActorKind } {
  if (actor.kind === "player") return { actorPlayerId: actor.playerId, actorKind: "player" };
  return { actorPlayerId: null, actorKind: actor.kind };
}

function assertCanManage(actor: Actor): void {
  if (actor.kind === "player" && !canManageAdmins(actor.access)) throw new RoleError("forbidden");
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The store review account can't be given any role (lib/review-signin.ts). */
async function refuseReviewAccount(db: Db, playerId: number): Promise<void> {
  const { rows } = await db.query(`SELECT email FROM players WHERE id = $1;`, [playerId]);
  if (isReviewAccountEmail(rows[0]?.email as string | null | undefined)) throw new RoleError("review_account", "The store review account can't hold a role.");
}

export type SetRoleResult =
  | { kind: "granted"; playerId: number; previousRole: ClubRole | null; role: ClubRole }
  | { kind: "unchanged"; playerId: number; role: ClubRole }
  | { kind: "invited"; inviteId: number; email: string; role: ClubRole };

/**
 * Give someone a club role by email. An existing account gets it straight
 * away; anyone else gets an invite applied on their first sign-in. Changing
 * the last owner to a lesser role is refused.
 */
export async function setRoleByEmail(db: Db, actor: Actor, input: { email: string; role: string }): Promise<SetRoleResult> {
  assertCanManage(actor);
  if (!isClubRole(input.role)) throw new RoleError("invalid_role");
  const email = normalizeEmail(input.email);
  if (!EMAIL_RE.test(email) || email.length > 254) throw new RoleError("invalid_email");
  if (isReviewAccountEmail(email)) throw new RoleError("review_account", "The store review account can't hold a role.");
  const role = input.role;
  const { actorPlayerId, actorKind } = actorFields(actor);

  const found = await db.query(`SELECT id FROM players WHERE email = $1 AND deleted_at IS NULL;`, [email]);
  const playerId = found.rows[0] ? Number(found.rows[0].id) : null;

  if (playerId === null) {
    // Replace any pending invite for this email with the new role.
    await db.query(
      `UPDATE admin_invites SET revoked_at = NOW()
       WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND tenant_id = ${club(2)};`,
      [email, defaultTenantSlug()],
    );
    const { rows } = await db.query(
      `INSERT INTO admin_invites (tenant_id, email, role, invited_by) VALUES (${club(4)}, $1, $2, $3) RETURNING id;`,
      [email, role, actorPlayerId, defaultTenantSlug()],
    );
    const inviteId = Number(rows[0].id);
    await writeAudit(db, { actorPlayerId, actorKind, action: "admin.invited", target: `email:${email}`, meta: { role, inviteId } });
    return { kind: "invited", inviteId, email, role };
  }

  return setRoleForPlayer(db, actor, playerId, role);
}

export async function setRoleForPlayer(db: Db, actor: Actor, playerId: number, role: ClubRole): Promise<SetRoleResult> {
  assertCanManage(actor);
  if (!isClubRole(role)) throw new RoleError("invalid_role");
  await refuseReviewAccount(db, playerId);
  const { actorPlayerId, actorKind } = actorFields(actor);

  const slug = defaultTenantSlug();
  const before = await db.query(`SELECT role FROM club_roles WHERE player_id = $1 AND tenant_id = ${club(2)};`, [playerId, slug]);
  const previousRole = isClubRole(before.rows[0]?.role) ? (before.rows[0].role as ClubRole) : null;
  if (previousRole === role) return { kind: "unchanged", playerId, role };

  if (previousRole === null) {
    const ins = await db.query(
      `INSERT INTO club_roles (tenant_id, player_id, role, granted_by)
       SELECT ${club(4)}, p.id, $2, $3 FROM players p
       WHERE p.id = $1 AND p.deleted_at IS NULL
       ON CONFLICT (tenant_id, player_id) DO NOTHING RETURNING role;`,
      [playerId, role, actorPlayerId, slug],
    );
    if (!ins.rows[0]) throw new RoleError("not_found");
  } else {
    // One statement: the club's owner rows are locked, and an owner is only
    // changed while another live owner of the club remains.
    const upd = await db.query(
      `WITH owners AS (SELECT player_id FROM club_roles WHERE role = 'owner' AND tenant_id = ${club(4)} FOR UPDATE)
       UPDATE club_roles SET role = $2, granted_by = $3, updated_at = NOW()
       WHERE player_id = $1 AND tenant_id = ${club(4)}
         AND (role <> 'owner' OR $2 = 'owner' OR (
           SELECT count(*) FROM owners o JOIN players p ON p.id = o.player_id
           WHERE p.deleted_at IS NULL AND o.player_id <> $1) > 0)
       RETURNING role;`,
      [playerId, role, actorPlayerId, slug],
    );
    if (!upd.rows[0]) throw new RoleError("last_owner", "The last owner can't be demoted.");
  }
  await writeAudit(db, {
    actorPlayerId,
    actorKind,
    action: previousRole ? "admin.role_changed" : "admin.granted",
    target: `player:${playerId}`,
    meta: { from: previousRole, to: role },
  });
  return { kind: "granted", playerId, previousRole, role };
}

/** Take away someone's club role. The last owner can't be removed. */
export async function removeRole(db: Db, actor: Actor, playerId: number): Promise<{ removed: ClubRole | null }> {
  assertCanManage(actor);
  const { actorPlayerId, actorKind } = actorFields(actor);
  const slug = defaultTenantSlug();
  const { rows } = await db.query(
    `WITH owners AS (SELECT player_id FROM club_roles WHERE role = 'owner' AND tenant_id = ${club(2)} FOR UPDATE)
     DELETE FROM club_roles
     WHERE player_id = $1 AND tenant_id = ${club(2)}
       AND (role <> 'owner' OR (
         SELECT count(*) FROM owners o JOIN players p ON p.id = o.player_id
         WHERE p.deleted_at IS NULL AND o.player_id <> $1) > 0)
     RETURNING role;`,
    [playerId, slug],
  );
  if (!rows[0]) {
    const exists = await db.query(`SELECT role FROM club_roles WHERE player_id = $1 AND tenant_id = ${club(2)};`, [playerId, slug]);
    if (exists.rows[0]) throw new RoleError("last_owner", "The last owner can't be removed.");
    return { removed: null };
  }
  const removed = rows[0].role as ClubRole;
  await writeAudit(db, { actorPlayerId, actorKind, action: "admin.removed", target: `player:${playerId}`, meta: { role: removed } });
  return { removed };
}

export async function revokeInvite(db: Db, actor: Actor, inviteId: number): Promise<boolean> {
  assertCanManage(actor);
  const { actorPlayerId, actorKind } = actorFields(actor);
  const { rows } = await db.query(
    `UPDATE admin_invites SET revoked_at = NOW()
     WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND tenant_id = ${club(2)} RETURNING email, role;`,
    [inviteId, defaultTenantSlug()],
  );
  if (!rows[0]) return false;
  await writeAudit(db, { actorPlayerId, actorKind, action: "admin.invite_revoked", target: `email:${rows[0].email}`, meta: { inviteId, role: rows[0].role } });
  return true;
}

/** Platform admins: only platform admins (or the grant script) change this list. */
export async function setPlatformAdmin(db: Db, actor: Actor, playerId: number, on: boolean): Promise<boolean> {
  if (actor.kind === "player" && !actor.access.platformAdmin) throw new RoleError("forbidden");
  if (actor.kind === "player" && !on && actor.playerId === playerId) throw new RoleError("self", "You can't remove your own platform access.");
  if (on) await refuseReviewAccount(db, playerId);
  const { actorPlayerId, actorKind } = actorFields(actor);
  if (on) {
    const { rows } = await db.query(
      `INSERT INTO platform_admins (player_id, granted_by)
       SELECT id, $2 FROM players WHERE id = $1 AND deleted_at IS NULL
       ON CONFLICT (player_id) DO NOTHING RETURNING player_id;`,
      [playerId, actorPlayerId],
    );
    if (!rows[0]) return false;
  } else {
    const remaining = await db.query(`SELECT count(*)::int AS n FROM platform_admins WHERE player_id <> $1;`, [playerId]);
    if (Number(remaining.rows[0]?.n) === 0) throw new RoleError("last_owner", "The last platform admin can't be removed.");
    const { rowCount } = await db.query(`DELETE FROM platform_admins WHERE player_id = $1;`, [playerId]);
    if (!rowCount) return false;
  }
  await writeAudit(db, { actorPlayerId, actorKind, action: on ? "platform.granted" : "platform.removed", target: `player:${playerId}` });
  return true;
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

/** "break-glass" appears only on rows written before the password login was removed (Phase 2). */
export type AuditActorKind = "player" | "break-glass" | "script" | "system";

export type AuditEntry = {
  actorPlayerId: number | null;
  actorKind: AuditActorKind;
  action: string;
  target?: string | null;
  meta?: Record<string, unknown>;
};

export async function writeAudit(db: Db, e: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO admin_audit_log (tenant_id, actor_player_id, actor_kind, action, target, meta)
     VALUES (${club(6)}, $1, $2, $3, $4, $5::jsonb);`,
    [e.actorPlayerId, e.actorKind, e.action.slice(0, 200), e.target?.slice(0, 300) ?? null, JSON.stringify(e.meta ?? {}), defaultTenantSlug()],
  );
}

export type AuditRow = AuditEntry & { id: number; at: string; actorName: string | null };

export async function listAudit(db: Db, limit = 100): Promise<AuditRow[]> {
  const { rows } = await db.query(
    `SELECT l.id, l.at, l.actor_player_id, l.actor_kind, l.action, l.target, l.meta,
            nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), '') AS actor_name
     FROM admin_audit_log l LEFT JOIN players p ON p.id = l.actor_player_id
     WHERE l.tenant_id = ${club(2)}
     ORDER BY l.at DESC, l.id DESC LIMIT $1;`,
    [Math.min(Math.max(limit, 1), 500), defaultTenantSlug()],
  );
  return rows.map(auditRowOf);
}

function auditRowOf(r: Record<string, unknown>): AuditRow {
  return {
    id: Number(r.id),
    at: new Date(r.at as string).toISOString(),
    actorPlayerId: r.actor_player_id === null ? null : Number(r.actor_player_id),
    actorKind: r.actor_kind as AuditActorKind,
    action: String(r.action),
    target: (r.target as string | null) ?? null,
    meta: (r.meta as Record<string, unknown>) ?? {},
    actorName: (r.actor_name as string | null) ?? null,
  };
}

export type AuditPage = { rows: AuditRow[]; total: number; page: number; pages: number; pageSize: number };

/**
 * One page of this club's audit log, newest first, narrowed by who did it
 * (name, email, or "script"/"system"), what, whether it went through, and a
 * date range in the club's time zone. A page past the end falls back to the
 * last one. Same club scope as listAudit: nothing from another club.
 */
export async function queryAudit(db: Db, filter: AuditFilter = {}, page = 1, pageSize = AUDIT_PAGE_SIZE): Promise<AuditPage> {
  const params: unknown[] = [defaultTenantSlug()];
  const where: string[] = [`l.tenant_id = ${club(1)}`];
  const arg = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (filter.actor) {
    // strpos, not LIKE: a typed % or _ is just a character.
    const text = arg(filter.actor.toLowerCase());
    where.push(`(strpos(lower(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ${text}) > 0 OR strpos(lower(coalesce(p.email, '')), ${text}) > 0 OR l.actor_kind = ${text})`);
  }
  if (filter.action) where.push(`l.action = ${arg(filter.action)}`);
  if (filter.outcome === "ok") where.push(`coalesce(l.meta->>'outcome', '') NOT IN ('refused', 'failed')`);
  else if (filter.outcome) where.push(`l.meta->>'outcome' = ${arg(filter.outcome)}`);
  if (filter.from) where.push(`l.at >= (${arg(filter.from)}::date)::timestamp AT TIME ZONE ${arg(CLUB_TIME_ZONE)}`);
  if (filter.to) where.push(`l.at < ((${arg(filter.to)}::date + 1)::timestamp AT TIME ZONE ${arg(CLUB_TIME_ZONE)})`);
  const whereSql = where.join(" AND ");
  const from = `FROM admin_audit_log l LEFT JOIN players p ON p.id = l.actor_player_id`;

  const size = Number.isFinite(pageSize) ? Math.min(Math.max(Math.floor(pageSize), 1), 200) : AUDIT_PAGE_SIZE;
  const count = await db.query(`SELECT count(*)::int AS n ${from} WHERE ${whereSql};`, params);
  const total = Number(count.rows[0]?.n ?? 0);
  const pages = Math.max(Math.ceil(total / size), 1);
  const current = Math.min(Math.max(Math.floor(page) || 1, 1), pages);
  const { rows } = await db.query(
    `SELECT l.id, l.at, l.actor_player_id, l.actor_kind, l.action, l.target, l.meta,
            nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), '') AS actor_name
     ${from} WHERE ${whereSql}
     ORDER BY l.at DESC, l.id DESC LIMIT ${size} OFFSET ${(current - 1) * size};`,
    params,
  );
  return { rows: rows.map(auditRowOf), total, page: current, pages, pageSize: size };
}

/** The actions this club's log has, most used first (the filter's list). */
export async function auditActions(db: Db, limit = 200): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT action FROM admin_audit_log WHERE tenant_id = ${club(1)} GROUP BY action ORDER BY count(*) DESC, action LIMIT ${Math.min(Math.max(limit, 1), 500)};`,
    [defaultTenantSlug()],
  );
  return rows.map((r) => String(r.action));
}

/**
 * The only posted fields the audit log may keep (audit H7, 25 Nov 2026):
 * ids and choices that say WHICH record and WHAT was chosen. Everything else
 * is dropped, so names, emails, phone numbers, messages, notes, reasons and
 * anything a later module posts (a junior's medical notes) can never land in
 * the log by accident. A new field is not recorded until it is added here on
 * purpose; add only ids and fixed choices, never free text.
 */
export const AUDIT_FIELD_ALLOW_LIST: ReadonlySet<string> = new Set([
  // Which record.
  "id", "playerId", "memberId", "membershipId", "orderId", "entryId", "ruleId", "inviteId", "bankTxnId", "payoutId", "planId", "moduleId",
  // What was chosen.
  "role", "on", "lock", "op", "kind", "status", "plan", "day", "date", "startDate", "entryDate", "method", "payment", "choice",
  "keep", "merge", "active", "featured", "sendEmail", "category", "size", "courts", "amount", "price", "priceMode",
  "maxCasualSpots", "bookingLockDays",
  // Export and report filters (GET).
  "filter", "orders", "preset", "from", "to", "fy",
]);

/** Next.js server actions prefix bound form fields ("_1_playerId") and add their own ("1_$ACTION_ID_…", "0"). */
function auditFieldName(rawKey: string): string | null {
  if (rawKey.includes("$ACTION") || /^\d+$/.test(rawKey)) return null;
  return rawKey.replace(/^_?\d+_/, "");
}

/** The allow-listed fields of a request, values trimmed to 120 characters. */
export function auditFields(entries: Iterable<[string, string]>): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [rawKey, v] of entries) {
    const k = auditFieldName(rawKey);
    if (k === null || !AUDIT_FIELD_ALLOW_LIST.has(k)) continue;
    fields[k] = String(v).slice(0, 120);
  }
  return fields;
}

/** Who or what the request acted on: the first id it names (the member's email where a form has no id). */
export function auditTarget(entries: Iterable<[string, string]>): string {
  const named = new Map<string, string>();
  for (const [rawKey, v] of entries) {
    const k = auditFieldName(rawKey);
    if (k !== null && !named.has(k)) named.set(k, String(v).slice(0, 120));
  }
  for (const k of ["id", "memberId", "membershipId", "playerId", "email", "orderId", "entryId", "moduleId"]) {
    const v = named.get(k);
    if (v) return v;
  }
  return "";
}

/**
 * The audit summary of an admin request: method, path, server action id and
 * the allow-listed posted fields (AUDIT_FIELD_ALLOW_LIST). Written by the
 * middleware for every admin POST before it runs, so an attempt is on record
 * even when its action writes no row of its own. Actions that matter write
 * their own row with the outcome (lib/admin-audit.ts).
 */
export function summarizeAdminRequest(input: {
  method: string;
  path: string;
  actionId?: string | null;
  fields?: [string, string][];
}): { action: string; target: string; meta: Record<string, unknown> } {
  const fields = auditFields(input.fields ?? []);
  const target = auditTarget(input.fields ?? []);
  return {
    action: `${input.method} ${input.path}`.slice(0, 200),
    target: target || input.path,
    meta: { ...(input.actionId ? { serverAction: input.actionId } : {}), ...(Object.keys(fields).length ? { fields } : {}) },
  };
}

// ---------------------------------------------------------------------------
// Handoff links (native app → admin in the in-app browser, already signed in)
// ---------------------------------------------------------------------------

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** A handoff token's exact shape: 32 random bytes, base64url (the same shape as an app handover's, lib/app-handover.ts). */
const HANDOFF_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * `signedInAt`: when the person asking really signed in. It is kept on the row
 * (as its created_at) so the session the link starts carries that time on:
 * opening admin through a link is never a new sign-in for the step-up checks.
 */
export async function createHandoff(db: Db, playerId: number, signedInAt?: Date): Promise<{ token: string; expiresInSeconds: number }> {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.query(
    `INSERT INTO admin_handoffs (token_hash, player_id, created_at, expires_at) VALUES ($1, $2, COALESCE($4::timestamptz, NOW()), NOW() + ($3 * INTERVAL '1 second'));`,
    [sha256(token), playerId, HANDOFF_TTL_SECONDS, signedInAt ? signedInAt.toISOString() : null],
  );
  // Old links are useless after a minute; keep the table small.
  await db.query(`DELETE FROM admin_handoffs WHERE expires_at < NOW() - INTERVAL '1 day';`);
  return { token, expiresInSeconds: HANDOFF_TTL_SECONDS };
}

/**
 * Single use: only the request that marks it used gets the player id. Only the
 * exact token shape is taken, so a string built to match an app handover row
 * (lib/app-handover.ts, the same table under its own hash label) can't open admin.
 */
export async function consumeHandoff(db: Db, token: string): Promise<number | null> {
  return (await consumeHandoffSession(db, token))?.playerId ?? null;
}

/** As consumeHandoff, with the sign-in time the link was made with (createHandoff). */
export async function consumeHandoffSession(db: Db, token: string): Promise<{ playerId: number; signedInAt: Date } | null> {
  if (!HANDOFF_TOKEN.test(token)) return null;
  const { rows } = await db.query(
    `UPDATE admin_handoffs SET used_at = NOW()
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
     RETURNING player_id, created_at;`,
    [sha256(token)],
  );
  return rows[0] ? { playerId: Number(rows[0].player_id), signedInAt: new Date(rows[0].created_at as string | Date) } : null;
}
