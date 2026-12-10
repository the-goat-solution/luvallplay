// Daily data clean-up (W11 task 11.3): what the database may forget, and when.
//
// Each rule is ONE parameterised statement, so it can be read and approved on
// its own. A rule deletes only what its WHERE says and nothing else. The
// retention periods follow the privacy policy (W2.1):
//
//   player_sessions  expired (expires_at in the past)
//   auth_codes       used or expired, and made more than 1 day ago (the sign-in
//                    throttle counts a day's codes by created_at, so a newer
//                    code stays even when used)
//   rate_limits      window ended more than 2 days ago
//   stripe_events    processed more than 90 days ago
//   surface_seen     player_events "where used" rows (lib/surface-seen.ts)
//                    older than 90 days
//   shadow_log       admin_audit_log rows 'shadow.*' older than 30 days
//   self_serve_drafts
//                    club applications from the public page never submitted
//                    and untouched for 30 days, with their logo and font
//                    (expireSelfServeDrafts, below)
//   deleted_account_absences
//                    player_absences of a deleted account whose play day has
//                    passed. Account deletion keeps the future-dated ones (the
//                    kept membership's roster matches them by email) linked to
//                    the deleted account; they go here once their day is over
//                    (lib/account-data.ts).
//
// player_sessions, auth_codes, rate_limits, stripe_events and player_events are platform
// tables (no club: db/tenancy.ts PLATFORM_TABLES). admin_audit_log and
// player_absences are a club's: their rules name the club themselves, so they
// are safe under TENANT_SCOPE off, shadow and enforce alike, and the cron runs
// them once for each club.

import type { Db } from "./club-config.ts";
import { expireStaleDrafts, type Db as OnboardingDb } from "./onboarding/store.ts";

const DAY_MS = 86_400_000;

export type RuleScope = "platform" | "club";

export type HousekeepingRule = {
  id: string;
  scope: RuleScope;
  /** What it forgets, in the owner's words (System check page). */
  label: string;
  retention: string;
  /** The statement that deletes. $1 is the cutoff; the club rule's $2 is the club's slug. */
  deleteSql: string;
  /** The same WHERE as a count: the dry run. */
  countSql: string;
  /** How many days before now the cutoff $1 is. */
  cutoffDays: number;
};

function rule(r: Omit<HousekeepingRule, "countSql" | "deleteSql"> & { table: string; where: string }): HousekeepingRule {
  const { table, where, ...rest } = r;
  return {
    ...rest,
    deleteSql: `DELETE FROM ${table} WHERE ${where};`,
    countSql: `SELECT count(*)::int AS n FROM ${table} WHERE ${where};`,
  };
}

export const HOUSEKEEPING_RULES: readonly HousekeepingRule[] = [
  rule({
    id: "player_sessions",
    scope: "platform",
    label: "Expired sign-in sessions",
    retention: "deleted once expired",
    cutoffDays: 0,
    table: "player_sessions",
    where: "expires_at < $1::timestamptz",
  }),
  rule({
    id: "auth_codes",
    scope: "platform",
    label: "Used or expired sign-in codes",
    retention: "deleted when used or expired, and more than 1 day old",
    cutoffDays: 1,
    table: "auth_codes",
    where: "(consumed_at IS NOT NULL OR expires_at < $1::timestamptz) AND created_at < $1::timestamptz",
  }),
  rule({
    id: "rate_limits",
    scope: "platform",
    label: "Old rate-limit counters",
    retention: "deleted 2 days after the window ended",
    cutoffDays: 2,
    table: "rate_limits",
    where: "reset_at < $1::timestamptz",
  }),
  rule({
    id: "stripe_events",
    scope: "platform",
    label: "Processed Stripe event ids",
    retention: "deleted after 90 days",
    cutoffDays: 90,
    table: "stripe_events",
    where: "processed_at < $1::timestamptz",
  }),
  rule({
    id: "surface_seen",
    scope: "platform",
    label: "Where members used their account (website or app), day by day",
    retention: "deleted after 90 days",
    cutoffDays: 90,
    table: "player_events",
    where: "event = 'surface_seen' AND created_at < $1::timestamptz",
  }),
  rule({
    id: "shadow_log",
    scope: "club",
    label: "Shadow-read records",
    retention: "deleted after 30 days",
    cutoffDays: 30,
    table: "admin_audit_log",
    where: "action LIKE 'shadow.%' AND at < $1::timestamptz AND tenant_id = (SELECT id FROM tenants WHERE slug = $2)",
  }),
  rule({
    id: "deleted_account_absences",
    scope: "club",
    label: "Past absences of deleted accounts",
    retention: "deleted once the play day has passed",
    cutoffDays: 1,
    table: "player_absences",
    where:
      "session_date < $1::timestamptz::date AND tenant_id = (SELECT id FROM tenants WHERE slug = $2) AND user_id IN (SELECT id FROM players WHERE deleted_at IS NOT NULL)",
  }),
];

export type HousekeepingResult = { id: string; label: string; scope: RuleScope; matched: number; deleted: number };

export type HousekeepingOptions = {
  /** false (the default) only counts. */
  apply?: boolean;
  now?: Date;
  /** Which rules: the platform's (once) or a club's (once for each club). */
  scope: RuleScope;
  /** Required for scope "club". */
  clubSlug?: string;
};

/** Runs the rules of one scope. Dry run unless `apply` is true. */
export async function runHousekeeping(db: Db, opts: HousekeepingOptions): Promise<HousekeepingResult[]> {
  const now = opts.now ?? new Date();
  if (opts.scope === "club" && !opts.clubSlug) throw new Error("Housekeeping for a club needs the club's slug.");
  const out: HousekeepingResult[] = [];
  for (const r of HOUSEKEEPING_RULES.filter((x) => x.scope === opts.scope)) {
    const params: unknown[] = [new Date(now.getTime() - r.cutoffDays * DAY_MS).toISOString()];
    if (r.scope === "club") params.push(opts.clubSlug);
    const { rows } = await db.query(r.countSql, params);
    const matched = Number(rows[0]?.n ?? 0);
    let deleted = 0;
    if (opts.apply && matched > 0) {
      const res = (await db.query(r.deleteSql, params)) as { rowCount?: number | null };
      deleted = res.rowCount ?? 0;
    }
    out.push({ id: r.id, label: r.label, scope: r.scope, matched, deleted });
  }
  return out;
}

// ── Applicants' stale drafts (onboarding plan O-4) ──────────────────────────
//
// A draft from the public "Start your club" page that nobody has touched for
// 30 days is deleted (lib/onboarding/store.ts expireStaleDrafts), and the
// logo and font it named go with it (the caller passes uploads.ts
// deleteClubFiles, so this file loads no storage client). Never a console
// draft, never a submitted, declined or created application. Like the rules
// above, it only counts until HOUSEKEEPING_APPLY=1.

export const STALE_DRAFT_DAYS = 30;

export type StaleDraftResult = { id: "self_serve_drafts"; label: string; matched: number; deleted: number };

export async function expireSelfServeDrafts(
  db: OnboardingDb,
  opts: { apply?: boolean; now?: Date; deleteFiles?: (urls: string[], onboardingId: number) => Promise<void> } = {},
): Promise<StaleDraftResult> {
  const found = await expireStaleDrafts(db, STALE_DRAFT_DAYS, { apply: opts.apply === true, now: opts.now });
  if (opts.apply === true && opts.deleteFiles) {
    for (const d of found) if (d.files.length) await opts.deleteFiles(d.files, d.id);
  }
  return { id: "self_serve_drafts", label: "Club applications never submitted, untouched for 30 days", matched: found.length, deleted: opts.apply === true ? found.length : 0 };
}
