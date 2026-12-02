// Where the automatic cutover keeps its stage: one club setting
// (club_settings "player_app_cutover", per club), written only by the daily
// job (lib/cutover-run.ts) and read wherever the stage matters
// (lib/player-links.ts, and the /profile forward once it is built).
//
// The value: { stage, reached: { "1": day, … }, pagesMove: { date,
// announcedOn } | null, lease, lastRun }. `lease` lets one run at a time act
// (the job emails members, so two overlapping runs must not both send).
//
// Takes a small `Db` (anything with query(text, params)) like
// lib/admin-roles.ts, so tests run it against a real Postgres. The club is
// always named in the statement, so it is right under TENANT_SCOPE off,
// shadow and enforce alike.
import { cutoverStage, stageOverride, playerAppUrl, type CutoverStage } from "./app-cutover.ts";
import { EMPTY_STATE, parseCutoverState, type CutoverState } from "./cutover-engine.ts";
import { defaultTenantSlug } from "./tenant-members.ts";

export type Db = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;
};

export const CUTOVER_SETTING = "player_app_cutover";
const LEASE_MS = 10 * 60 * 1000;
const club = (n: number) => `COALESCE(app_tenant_id(), (SELECT id FROM tenants WHERE slug = $${n}))`;

/** The stored state, or the empty one (stage 0) when there is none. */
export async function readCutoverState(db: Db, clubSlug: string): Promise<CutoverState & { lastRun: unknown }> {
  const { rows } = await db.query(`SELECT value FROM club_settings WHERE key = $1 AND tenant_id = ${club(2)};`, [CUTOVER_SETTING, clubSlug]);
  const value = rows[0]?.value as Record<string, unknown> | undefined;
  return { ...parseCutoverState(value), lastRun: value?.lastRun ?? null };
}

/**
 * Takes the run's lease: true when this run may act, false while another run
 * holds it (a lease ends by itself after 10 minutes, so a run that died
 * doesn't block the next day's).
 */
export async function takeCutoverLease(db: Db, clubSlug: string, now: Date): Promise<boolean> {
  await db.query(
    `INSERT INTO club_settings (tenant_id, key, value) VALUES (${club(3)}, $1, $2::jsonb) ON CONFLICT (tenant_id, key) DO NOTHING;`,
    [CUTOVER_SETTING, JSON.stringify(EMPTY_STATE), clubSlug],
  );
  const res = await db.query(
    `UPDATE club_settings SET value = jsonb_set(value, '{lease}', to_jsonb($3::text)), updated_at = NOW()
     WHERE key = $1 AND tenant_id = ${club(2)}
       AND (value->>'lease' IS NULL OR (value->>'lease')::timestamptz < $4::timestamptz);`,
    [CUTOVER_SETTING, clubSlug, new Date(now.getTime() + LEASE_MS).toISOString(), now.toISOString()],
  );
  return (res.rowCount ?? 0) > 0;
}

/**
 * Writes the state and gives the lease back; with `keepLease` the run keeps
 * it (the run writes its decision before acting on it, then again at the end).
 */
export async function saveCutoverState(db: Db, clubSlug: string, state: CutoverState, lastRun: unknown, opts: { keepLease?: boolean } = {}): Promise<void> {
  const value = { stage: state.stage, reached: state.reached, pagesMove: state.pagesMove, lastRun };
  const set = opts.keepLease ? `$3::jsonb || jsonb_build_object('lease', value->'lease')` : `$3::jsonb`;
  await db.query(
    `UPDATE club_settings SET value = ${set}, updated_at = NOW() WHERE key = $1 AND tenant_id = ${club(2)};`,
    [CUTOVER_SETTING, clubSlug, JSON.stringify(value)],
  );
}

/** Gives the lease back without changing anything else (a run that failed). */
export async function releaseCutoverLease(db: Db, clubSlug: string): Promise<void> {
  await db.query(`UPDATE club_settings SET value = value - 'lease' WHERE key = $1 AND tenant_id = ${club(2)};`, [CUTOVER_SETTING, clubSlug]);
}

// ── The stage in force, for the rest of the website ──────────────────────────

const MEMO_MS = 60_000;
const memo = new Map<string, { stage: CutoverStage; at: number }>();

/** Forget the remembered stage (tests, and the job after it moved one). */
export function forgetStoredCutoverStage(): void {
  memo.clear();
}

/**
 * The stage the job has reached for this deployment's club, remembered for a
 * minute per server instance. 0 without a database, and when it can't be
 * read (a stage that can't be read never moves anyone).
 */
export async function storedCutoverStage(): Promise<CutoverStage> {
  if (!process.env.POSTGRES_URL) return 0;
  const slug = defaultTenantSlug();
  const hit = memo.get(slug);
  if (hit && Date.now() - hit.at < MEMO_MS) return hit.stage;
  let stage: CutoverStage = 0;
  try {
    const { sql } = await import("./database.ts");
    stage = (await readCutoverState(sql, slug)).stage;
  } catch (err) {
    console.error("[cutover] could not read the stage:", (err as Error)?.message ?? err);
  }
  memo.set(slug, { stage, at: Date.now() });
  return stage;
}

/**
 * The stage in force for the website: 0 without PLAYER_APP_URL; the owner's
 * PLAYER_APP_STAGE when set (no database read); else the stored stage.
 */
export async function currentCutoverStage(env: Record<string, string | undefined> = process.env): Promise<CutoverStage> {
  if (!playerAppUrl(env.PLAYER_APP_URL ?? "")) return 0;
  if (stageOverride(env) !== null) return cutoverStage(env);
  return cutoverStage(env, await storedCutoverStage());
}
