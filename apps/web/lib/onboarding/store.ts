// The clubs being set up from the platform console (club_onboardings,
// migration 0036): one row each, the answers saved as the admin goes.
// A platform table: no club's rows are read or written here.
//
// Takes a small `Db` (anything with query(text, params)), so the app and the
// tests (node-postgres) share it.
import { readDraft, type Draft, type Mapping, type DateOrder, cleanMapping } from "@luvallplay/core/onboarding";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };

export type SavedMapping = { signature: string; mapping: Mapping; dateOrder: DateOrder; source: "ai" | "names" };
export type ImportCounts = { at: string; rows: number; newAccounts: number; joined: number; memberships: number; skipped: number };

export type Onboarding = {
  id: number;
  draft: Draft;
  step: number;
  status: "draft" | "created" | "abandoned";
  clubId: number | null;
  mapping: SavedMapping | null;
  lastImport: ImportCounts | null;
  updatedAt: string;
};

function mappingOf(v: unknown): SavedMapping | null {
  if (!v || typeof v !== "object") return null;
  const m = v as Record<string, unknown>;
  if (typeof m.signature !== "string" || !Array.isArray(m.mapping)) return null;
  const dateOrder = m.dateOrder === "mdy" || m.dateOrder === "ymd" ? m.dateOrder : "dmy";
  return { signature: m.signature, mapping: cleanMapping(m.mapping, m.mapping.length), dateOrder, source: m.source === "ai" ? "ai" : "names" };
}

function rowOf(r: Record<string, unknown>): Onboarding {
  return {
    id: Number(r.id),
    draft: readDraft(r.answers),
    step: Number(r.step),
    status: r.status as Onboarding["status"],
    clubId: r.club_id === null || r.club_id === undefined ? null : Number(r.club_id),
    mapping: mappingOf(r.import_mapping),
    lastImport: (r.last_import as ImportCounts | null) ?? null,
    updatedAt: new Date(r.updated_at as string).toISOString(),
  };
}

const COLUMNS = "id, answers, step, status, club_id, import_mapping, last_import, updated_at";

export async function listOnboardings(db: Db): Promise<Onboarding[]> {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM club_onboardings WHERE status <> 'abandoned' ORDER BY updated_at DESC LIMIT 100`);
  return rows.map(rowOf);
}

export async function getOnboarding(db: Db, id: number): Promise<Onboarding | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM club_onboardings WHERE id = $1`, [id]);
  return rows[0] ? rowOf(rows[0]) : null;
}

export async function startOnboarding(db: Db, actorPlayerId: number | null, draft: Draft): Promise<number> {
  const { rows } = await db.query(`INSERT INTO club_onboardings (answers, created_by) VALUES ($1::jsonb, $2) RETURNING id`, [JSON.stringify(draft), actorPlayerId]);
  return Number(rows[0].id);
}

/**
 * Saves the answers (a draft only: once the club exists, its own admin is
 * where it changes) and the furthest step reached. Returns false when the
 * row isn't a draft any more.
 */
export async function saveAnswers(db: Db, id: number, draft: Draft, step: number): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE club_onboardings SET answers = $2::jsonb, step = GREATEST(step, LEAST($3::int, 4))::smallint, updated_at = now()
     WHERE id = $1 AND status = 'draft' RETURNING id`,
    [id, JSON.stringify(draft), step],
  );
  return rows.length === 1;
}

export async function saveStep(db: Db, id: number, step: number): Promise<void> {
  await db.query(`UPDATE club_onboardings SET step = GREATEST(step, LEAST($2::int, 4))::smallint, updated_at = now() WHERE id = $1`, [id, step]);
}

export async function saveMapping(db: Db, id: number, mapping: SavedMapping): Promise<void> {
  await db.query(`UPDATE club_onboardings SET import_mapping = $2::jsonb, updated_at = now() WHERE id = $1 AND status <> 'abandoned'`, [id, JSON.stringify(mapping)]);
}

export async function saveImportCounts(db: Db, id: number, counts: ImportCounts): Promise<void> {
  await db.query(`UPDATE club_onboardings SET last_import = $2::jsonb, step = GREATEST(step, 4)::smallint, updated_at = now() WHERE id = $1`, [id, JSON.stringify(counts)]);
}

export async function abandonOnboarding(db: Db, id: number): Promise<boolean> {
  const { rows } = await db.query(`UPDATE club_onboardings SET status = 'abandoned', updated_at = now() WHERE id = $1 AND status = 'draft' RETURNING id`, [id]);
  return rows.length === 1;
}

/**
 * Whether the address is free: no club has it, and no other club being set
 * up asked for it first.
 */
export async function slugAvailable(db: Db, slug: string, exceptOnboarding: number | null): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM tenants WHERE slug = $1)
         OR EXISTS (SELECT 1 FROM club_onboardings WHERE status = 'draft' AND answers->'club'->>'slug' = $1 AND id IS DISTINCT FROM $2::int) AS taken`,
    [slug, exceptOnboarding],
  );
  return rows[0]?.taken !== true;
}
