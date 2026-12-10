// The clubs being set up (club_onboardings, migrations 0036 and 0070): one
// row each, the answers saved as they go. A platform table: no club's rows are
// read or written here.
//
// Two sources:
//   console     the platform console's wizard (lane O). A platform admin fills
//               it in and presses Create (create-club.ts).
//   self_serve  the public "Start your club" application (onboarding plan
//               O-4). The signed-in applicant fills in a draft and submits it;
//               a platform admin approves (the same Create) or declines it.
//               Submitting writes NOTHING of a club (no tenants row).
//
// Takes a small `Db` (anything with query(text, params)), so the app and the
// tests (node-postgres) share it. No extensionless relative imports: tests
// load this file directly.
//
// ── For the public /start pages ────────────────────────────────────────────
// Every function takes the platform connection first (`platformDb` from
// ./service.ts in the app). The applicant is the signed-in account; their
// email is the one their sign-in code went to (verified).
//
//   startSelfServeOnboarding(db, applicantPlayerId, draft)
//       → { id, created }   their one open application (draft or submitted),
//                           made now with `draft` when they had none.
//   getApplicantOnboarding(db, applicantPlayerId) → Onboarding | null
//       their open application, else their latest one (declined, created).
//   saveApplicantAnswers(db, id, applicantPlayerId, draft, step) → boolean
//       saves their draft; false when it isn't theirs or isn't a draft.
//   selfServeSlugProblem(db, slug, exceptOnboarding) → "err_slug" |
//       "err_slug_reserved" | "err_slug_taken" | null   (onboarding i18n keys)
//   submitOnboarding(db, id, applicant, termsVersion) → SubmitResult
//       checks the answers (draftProblems, the address), makes the owner's
//       email the applicant's, marks it submitted. Then tell the platform
//       admins: tellStaffAboutApplication(db, id) in ./notify.ts, after the
//       response.
//   READINESS: selfServeGate(env, await listReadinessGates(db)) in ./gate.ts
//       says whether the application is open at all.
//
// The console uses listSubmitted, declineOnboarding (approve is
// createClubFor in ./service.ts), and the housekeeping job
// expireStaleDrafts.
import { readDraft, draftProblems, SLUG_RE, RESERVED_SLUGS as HOST_SLUGS, type Draft, type DraftProblem, type Mapping, type DateOrder, cleanMapping } from "@luvallplay/core/onboarding";
import { CLUB_SLUG } from "../constants.ts";
import type { TickedGate } from "./gate.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };

export type SavedMapping = { signature: string; mapping: Mapping; dateOrder: DateOrder; source: "ai" | "names" };
export type ImportCounts = { at: string; rows: number; newAccounts: number; joined: number; memberships: number; skipped: number };

export type OnboardingStatus = "draft" | "submitted" | "created" | "declined" | "abandoned";
export type OnboardingSource = "console" | "self_serve";

export type Onboarding = {
  id: number;
  draft: Draft;
  step: number;
  status: OnboardingStatus;
  source: OnboardingSource;
  clubId: number | null;
  /** The applicant's account (self_serve only). */
  applicantPlayerId: number | null;
  submittedAt: string | null;
  termsVersion: string | null;
  /** Why a platform admin declined it. */
  reviewNote: string | null;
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

const isoOrNull = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).toISOString());
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function rowOf(r: Record<string, unknown>): Onboarding {
  return {
    id: Number(r.id),
    draft: readDraft(r.answers),
    step: Number(r.step),
    status: r.status as OnboardingStatus,
    source: r.source === "self_serve" ? "self_serve" : "console",
    clubId: numOrNull(r.club_id),
    applicantPlayerId: numOrNull(r.applicant_player_id),
    submittedAt: isoOrNull(r.submitted_at),
    termsVersion: (r.terms_version as string | null) ?? null,
    reviewNote: (r.review_note as string | null) ?? null,
    mapping: mappingOf(r.import_mapping),
    lastImport: (r.last_import as ImportCounts | null) ?? null,
    updatedAt: new Date(r.updated_at as string).toISOString(),
  };
}

const COLUMNS = "id, answers, step, status, source, club_id, applicant_player_id, submitted_at, terms_version, review_note, import_mapping, last_import, updated_at";

/** The console's list: its own clubs being set up, and approved applications. Applicants' drafts, waiting and declined applications are not in it. */
export async function listOnboardings(db: Db): Promise<Onboarding[]> {
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM club_onboardings
     WHERE status <> 'abandoned' AND (source = 'console' OR status = 'created')
     ORDER BY updated_at DESC LIMIT 100`,
  );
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
 * Whether the address is free: no club has it, and no other club asked for
 * it first: a console draft, or a submitted application. An applicant's
 * unsubmitted draft holds nothing (anyone could start one with any address).
 */
export async function slugAvailable(db: Db, slug: string, exceptOnboarding: number | null): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM tenants WHERE slug = $1)
         OR EXISTS (SELECT 1 FROM club_onboardings
                    WHERE ((source = 'console' AND status = 'draft') OR status = 'submitted')
                      AND answers->'club'->>'slug' = $1 AND id IS DISTINCT FROM $2::int) AS taken`,
    [slug, exceptOnboarding],
  );
  return rows[0]?.taken !== true;
}

// ── Self-serve applications ─────────────────────────────────────────────────

/**
 * Addresses a public application may never ask for: the platform's own hosts
 * (the core list, build plan §6.4), the public pages' words, and the built-in
 * club's. The console may still use any address the core list allows.
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  ...HOST_SLUGS,
  "start",
  "join",
  "signup",
  "sign-up",
  "register",
  "apply",
  "new",
  "club",
  "clubs",
  "demo",
  "test",
  "staging",
  "preview",
  "dev",
  "docs",
  "blog",
  "news",
  "about",
  "terms",
  "privacy",
  "legal",
  "security",
  "billing",
  "pay",
  "payments",
  "shop",
  "market",
  "marketplace",
  "email",
  "smtp",
  "ftp",
  "cdn",
  "media",
  "images",
  "img",
  "files",
  "root",
  "administrator",
  "superuser",
  "luvall",
  "luvallplay-app",
  "official",
  CLUB_SLUG,
]);

export type SlugProblemKey = "err_slug" | "err_slug_reserved" | "err_slug_taken";

/** What is wrong with an address a public application asks for (an onboarding i18n key), or null. */
export async function selfServeSlugProblem(db: Db, slug: string, exceptOnboarding: number | null): Promise<SlugProblemKey | null> {
  if (!SLUG_RE.test(slug) || slug.length < 3 || slug.length > 40) return "err_slug";
  if (RESERVED_SLUGS.has(slug)) return "err_slug_reserved";
  return (await slugAvailable(db, slug, exceptOnboarding)) ? null : "err_slug_taken";
}

/**
 * The applicant's one open application (a draft or one waiting), made now
 * with `draft` when they have none. Two presses at once make one row (the
 * partial unique index club_onboardings_applicant_open_key).
 */
export async function startSelfServeOnboarding(db: Db, applicantPlayerId: number, draft: Draft): Promise<{ id: number; created: boolean }> {
  const { rows } = await db.query(
    `INSERT INTO club_onboardings (answers, source, applicant_player_id, created_by)
     VALUES ($1::jsonb, 'self_serve', $2, $2)
     ON CONFLICT (applicant_player_id) WHERE source = 'self_serve' AND status IN ('draft', 'submitted') DO NOTHING
     RETURNING id`,
    [JSON.stringify(draft), applicantPlayerId],
  );
  if (rows[0]) return { id: Number(rows[0].id), created: true };
  const open = await getApplicantOnboarding(db, applicantPlayerId);
  if (!open) throw new Error("No open application after a conflict");
  return { id: open.id, created: false };
}

/** The applicant's open application (draft or submitted), else their most recent one; null when they never applied. */
export async function getApplicantOnboarding(db: Db, applicantPlayerId: number): Promise<Onboarding | null> {
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM club_onboardings
     WHERE source = 'self_serve' AND applicant_player_id = $1 AND status <> 'abandoned'
     ORDER BY (status IN ('draft', 'submitted')) DESC, updated_at DESC, id DESC LIMIT 1`,
    [applicantPlayerId],
  );
  return rows[0] ? rowOf(rows[0]) : null;
}

/** Saves the applicant's own draft. False when it isn't theirs, or isn't a draft any more. */
export async function saveApplicantAnswers(db: Db, id: number, applicantPlayerId: number, draft: Draft, step: number): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE club_onboardings SET answers = $3::jsonb, step = GREATEST(step, LEAST($4::int, 4))::smallint, updated_at = now()
     WHERE id = $1 AND source = 'self_serve' AND applicant_player_id = $2 AND status = 'draft' RETURNING id`,
    [id, applicantPlayerId, JSON.stringify(draft), step],
  );
  return rows.length === 1;
}

/** The signed-in applicant: their account and the email their sign-in code went to. */
export type Applicant = { playerId: number; email: string };

export type SubmitResult =
  | { ok: true; onboarding: Onboarding }
  | { ok: false; reason: "not_found" | "not_draft" | "terms" }
  | { ok: false; reason: "problems"; problems: DraftProblem[] };

/**
 * Submits the applicant's draft for a platform admin to review. The owner's
 * email becomes the applicant's own (verified) email, whatever the draft
 * said; the answers must have no problems and the address must be free and
 * not reserved. Nothing of a club is written (no tenants row): approval does
 * that. Idempotent per draft: a second submit answers not_draft.
 */
export async function submitOnboarding(db: Db, id: number, applicant: Applicant, termsVersion: string): Promise<SubmitResult> {
  const terms = termsVersion.trim();
  if (!terms || terms.length > 40) return { ok: false, reason: "terms" };
  const o = await getOnboarding(db, id);
  if (!o || o.source !== "self_serve" || o.applicantPlayerId !== applicant.playerId || o.status === "abandoned") return { ok: false, reason: "not_found" };
  if (o.status !== "draft") return { ok: false, reason: "not_draft" };
  const draft = readDraft({ ...o.draft, owner: { ...o.draft.owner, email: applicant.email } });
  const problems = draftProblems(draft);
  if (!problems.some((p) => p.field === "club.slug")) {
    const slug = await selfServeSlugProblem(db, draft.club.slug, id);
    if (slug) problems.push({ field: "club.slug", key: slug });
  }
  if (problems.length) return { ok: false, reason: "problems", problems };
  const { rows } = await db.query(
    `UPDATE club_onboardings
        SET answers = $3::jsonb, status = 'submitted', submitted_at = now(), terms_version = $4, step = 4, updated_at = now()
      WHERE id = $1 AND source = 'self_serve' AND applicant_player_id = $2 AND status = 'draft'
      RETURNING ${COLUMNS}`,
    [id, applicant.playerId, JSON.stringify(draft), terms],
  );
  return rows[0] ? { ok: true, onboarding: rowOf(rows[0]) } : { ok: false, reason: "not_draft" };
}

/** Applications waiting for a platform admin, oldest first (none is forgotten). */
export async function listSubmitted(db: Db): Promise<Onboarding[]> {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM club_onboardings WHERE status = 'submitted' ORDER BY submitted_at, id LIMIT 200`);
  return rows.map(rowOf);
}

/** Declines a waiting application with the reason (emailed to the applicant by the caller). False when it isn't waiting. */
export async function declineOnboarding(db: Db, id: number, reason: string): Promise<boolean> {
  const note = reason.trim().slice(0, 1000);
  if (!note) return false;
  const { rows } = await db.query(
    `UPDATE club_onboardings SET status = 'declined', review_note = $2, updated_at = now() WHERE id = $1 AND status = 'submitted' RETURNING id`,
    [id, note],
  );
  return rows.length === 1;
}

/** An expired draft: its id and the files it named (for the caller to delete). */
export type ExpiredDraft = { id: number; files: string[] };

/**
 * Deletes applicants' drafts nobody has touched for `days` days (never a
 * console draft, never a submitted, declined or created one). Returns each
 * one's id and the logo and font it named, so the caller can delete the
 * files (uploads.ts deleteClubFiles). With apply false it only counts.
 */
export async function expireStaleDrafts(db: Db, days = 30, opts: { apply?: boolean; now?: Date } = {}): Promise<ExpiredDraft[]> {
  const cutoff = new Date((opts.now ?? new Date()).getTime() - days * 86_400_000).toISOString();
  const where = `source = 'self_serve' AND status = 'draft' AND updated_at < $1::timestamptz`;
  const { rows } = await db.query(
    opts.apply === false ? `SELECT id, answers FROM club_onboardings WHERE ${where}` : `DELETE FROM club_onboardings WHERE ${where} RETURNING id, answers`,
    [cutoff],
  );
  return rows.map((r) => {
    const look = readDraft(r.answers).look;
    return { id: Number(r.id), files: [look.logoUrl, look.font?.src].filter((u): u is string => Boolean(u)) };
  });
}

// ── The readiness gates (platform_readiness_gates, 0070) ───────────────────

export async function listReadinessGates(db: Db): Promise<TickedGate[]> {
  const { rows } = await db.query(`SELECT gate, evidence_url, ticked_by, ticked_at FROM platform_readiness_gates ORDER BY gate`);
  return rows.map((r) => ({ gate: String(r.gate), evidenceUrl: String(r.evidence_url), tickedBy: numOrNull(r.ticked_by), tickedAt: new Date(r.ticked_at as string).toISOString() }));
}

/** Ticks a gate with its evidence link (again: the new link and who ticked it replace the old). The caller checks the gate id and the link (gate.ts). */
export async function tickReadinessGate(db: Db, gate: string, evidenceUrl: string, playerId: number | null): Promise<void> {
  await db.query(
    `INSERT INTO platform_readiness_gates (gate, evidence_url, ticked_by) VALUES ($1, $2, $3)
     ON CONFLICT (gate) DO UPDATE SET evidence_url = EXCLUDED.evidence_url, ticked_by = EXCLUDED.ticked_by, ticked_at = now()`,
    [gate, evidenceUrl, playerId],
  );
}

export async function untickReadinessGate(db: Db, gate: string): Promise<boolean> {
  const { rows } = await db.query(`DELETE FROM platform_readiness_gates WHERE gate = $1 RETURNING gate`, [gate]);
  return rows.length === 1;
}
