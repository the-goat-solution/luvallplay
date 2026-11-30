// Public questions on a listing, and the seller's answers (Marketplace plan,
// Task 3). There is no messaging on the platform: everything said before a
// sale is agreed is said here, in public, under the listing.
//
// - Every call asks loadVisibleListing first (lib/marketplace/visible.ts): a
//   listing the person can't open, and a question on one, answer
//   `not_found`, exactly as an id nobody has.
// - Words: a question (up to 300 characters) and an answer (up to 600) are
//   cleaned and screened by checkMarketText: contact details and what the
//   word screen rejects are `not_allowed` ("the contact button appears once
//   a sale is agreed"). A question the screen would hold is saved `held`,
//   seen only by its asker until a moderator decides, and makes no notice.
//   An answer has no `held` state of its own (it is shown with its
//   question), so an answer the screen would hold is refused as
//   `not_allowed`, as a listing's words are.
// - Asking needs the Marketplace joined under the current rules, a listing
//   that is someone else's, active or reserved, and at most 20 questions in
//   24 hours, counted behind the asker's lock (withPlayerLock).
// - Answering: the seller only, once per question, on their own player
//   listing while no moderator has hidden or removed it, and only a
//   question they can see. The asker gets an `answered` notice.
//
// Who sees a question on a listing they can open (questionVisibleSql):
// their own (unless removed: held and hidden ones show as such); anyone
// else's `visible` one, unless its asker is deleted, suspended from the
// Marketplace, in a block with the viewer either way, or in a block with the
// seller (then it leaves the listing for everyone). A held question is never
// shown to the seller.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { MARKET_LIMITS, checkMarketText } from "@luvallplay/core/marketplace";
import { notBlockedSql } from "../moderation/blocks.ts";
import { registerReportTarget } from "../moderation/reports.ts";
import { err, ok, type Result } from "../moderation/result.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { withPlayerLock } from "../player-lock.ts";
import type { LockDb } from "./listings.ts";
import { marketAccess, type Db } from "./members.ts";
import { loadVisibleListing } from "./visible.ts";

/** The most questions one read of a listing gives, oldest first. */
export const QUESTIONS_SHOWN = 200;

export type Question = {
  id: number;
  asker: { publicId: string; displayName: string };
  body: string;
  answer: string | null;
  answeredAt: string | null;
  /** `held` and `hidden` only ever on the viewer's own. */
  state: "visible" | "held" | "hidden";
  createdAt: string;
  mine: boolean;
};

type Options = { env?: Env };

const PARAM = /^\$[1-9][0-9]*$/;
const isRowId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;

/**
 * The condition that the viewer in `viewerParam` may read question `q` on
 * listing `l` (which they can already open). `report`: a block between the
 * viewer and the asker made after the question doesn't hide it.
 */
export function questionVisibleSql(viewerParam: string, { report = false }: { report?: boolean } = {}): string {
  if (!PARAM.test(viewerParam)) throw new Error(`questionVisibleSql: "${viewerParam}" is not a parameter like $1.`);
  const viewerBlock = report
    ? `NOT EXISTS (SELECT 1 FROM user_blocks rb WHERE ((rb.blocker_id = ${viewerParam} AND rb.blocked_id = q.asker_id) OR (rb.blocker_id = q.asker_id AND rb.blocked_id = ${viewerParam})) AND rb.created_at <= q.created_at)`
    : notBlockedSql(viewerParam, "q.asker_id");
  return `(q.state <> 'removed'
     AND EXISTS (SELECT 1 FROM players qp WHERE qp.id = q.asker_id AND qp.deleted_at IS NULL)
     AND (q.asker_id = ${viewerParam} OR (
           q.state = 'visible'
       AND ${viewerBlock}
       AND NOT EXISTS (SELECT 1 FROM user_blocks sb WHERE (sb.blocker_id = l.seller_player_id AND sb.blocked_id = q.asker_id) OR (sb.blocker_id = q.asker_id AND sb.blocked_id = l.seller_player_id))
       AND ${notSuspendedSql("q.asker_id", "market")})))`;
}

const COLUMNS = `q.id, q.asker_id, q.body, q.answer, q.answered_at, q.state, q.created_at, mm.public_id, mm.display_name`;
const FROM = `FROM market_questions q JOIN market_listings l ON l.id = q.listing_id JOIN market_members mm ON mm.player_id = q.asker_id`;

const iso = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string | Date).toISOString());

function question(r: Record<string, unknown>, viewerId: number): Question {
  return {
    id: Number(r.id),
    asker: { publicId: String(r.public_id), displayName: String(r.display_name) },
    body: String(r.body),
    answer: r.answer === null || r.answer === undefined ? null : String(r.answer),
    answeredAt: iso(r.answered_at),
    state: r.state as Question["state"],
    createdAt: iso(r.created_at)!,
    mine: Number(r.asker_id) === viewerId,
  };
}

/** The questions on a listing this viewer may read, oldest first (at most QUESTIONS_SHOWN). */
export async function listQuestions(db: Db, viewerId: number, listingId: unknown, { env = process.env }: Options = {}): Promise<Result<Question[], "not_found">> {
  const listing = await loadVisibleListing(db, viewerId, listingId, { env });
  if (!listing) return err("not_found");
  const { rows } = await db.query(
    `SELECT ${COLUMNS} ${FROM} WHERE q.listing_id = $2 AND ${questionVisibleSql("$1")} ORDER BY q.created_at, q.id LIMIT ${QUESTIONS_SHOWN}`,
    [viewerId, listing.id],
  );
  return ok(rows.map((r) => question(r, viewerId)));
}

export type AskError = "not_member" | "required" | "too_long" | "not_allowed" | "not_found" | "own_listing" | "club_listing" | "rate_limited";

/**
 * Asks a public question on someone else's listing. The words are checked
 * first (`required`, `too_long`, `not_allowed`), which says nothing about
 * the listing; then the listing (`not_found`, `own_listing`, and
 * `club_listing`: a club's own listing takes no questions, as nobody can
 * answer one in public yet; buyers ask the club in its inbox); then the
 * daily cap (`rate_limited`). `state: "held"` in the answer means only the
 * asker sees it for now. `db` must be able to give a connection (the cap's lock).
 */
export async function ask(db: LockDb, askerId: number, listingId: unknown, body: unknown, { env = process.env }: Options = {}): Promise<Result<Question, AskError>> {
  const access = await marketAccess(db, askerId, env);
  if (!access.ok) return err("not_found");
  if (!access.member || !access.rulesCurrent) return err("not_member");
  const words = checkMarketText(body, "question");
  if (!words.ok) return err(words.code);
  const listing = await loadVisibleListing(db, askerId, listingId, { env });
  if (!listing) return err("not_found");
  if (listing.role === "seller" || listing.sellerId === askerId) return err("own_listing");
  if (listing.clubListing) return err("club_listing");
  if (!listing.open && listing.status !== "committed") return err("not_found");
  const state = words.held ? "held" : "visible";
  try {
    return await withPlayerLock(db, askerId, "market.questions", async (tx) => {
      const today = await tx.query(`SELECT count(*)::int AS n FROM market_questions WHERE asker_id = $1 AND created_at > now() - interval '24 hours'`, [askerId]);
      if (Number(today.rows[0]?.n ?? 0) >= MARKET_LIMITS.questionsPerDay) return err("rate_limited");
      const { rows } = await tx.query(
        `WITH q AS (INSERT INTO market_questions (listing_id, asker_id, body, state) VALUES ($1, $2, $3, $4) RETURNING *)
         SELECT q.*, mm.public_id, mm.display_name FROM q JOIN market_members mm ON mm.player_id = q.asker_id`,
        [listing.id, askerId, words.text, state],
      );
      return ok(question(rows[0], askerId));
    });
  } catch (e) {
    // The listing was deleted for good between the look and the insert.
    if ((e as { code?: string }).code === "23503") return err("not_found");
    throw e;
  }
}

export type AnswerError = "required" | "too_long" | "not_allowed" | "not_found" | "already_answered";

/**
 * The seller answers a question on their own player listing, once. Anyone
 * else, a question they can't see (held, hidden, removed, from someone in a
 * block with them), and a listing a moderator hid or removed are
 * `not_found`. The asker gets an `answered` notice.
 */
export async function answer(db: Db, sellerId: number, questionId: unknown, body: unknown, { env = process.env }: Options = {}): Promise<Result<Question, AnswerError>> {
  const words = checkMarketText(body, "answer");
  if (!words.ok) return err(words.code);
  if (words.held) return err("not_allowed");
  if (!isRowId(questionId)) return err("not_found");
  const found = (await db.query(`SELECT listing_id FROM market_questions WHERE id = $1`, [questionId])).rows[0];
  if (!found) return err("not_found");
  const listing = await loadVisibleListing(db, sellerId, Number(found.listing_id), { env });
  if (!listing || listing.role !== "seller" || listing.status === "removed") return err("not_found");
  // One statement. The listing's row is taken first (FOR SHARE) with every condition on it: the seller's own
  // player listing, not hidden or removed by a moderator. A moderator's hide that holds the row makes this
  // wait, and then the row no longer qualifies: nothing is answered and no one is told.
  const { rows } = await db.query(
    `WITH l AS (
       SELECT id, seller_player_id FROM market_listings
       WHERE id = $4 AND seller_player_id = $1 AND seller_club_id IS NULL AND hidden_at IS NULL AND NOT removed_by_moderation AND status <> 'removed'
       FOR SHARE
     ), answered AS (
       UPDATE market_questions q SET answer = $3, answered_at = now()
       FROM l
       WHERE q.id = $2 AND l.id = q.listing_id AND q.state = 'visible' AND q.answer IS NULL AND q.asker_id <> $1 AND ${questionVisibleSql("$1")}
       RETURNING q.*
     ), told AS (
       INSERT INTO market_notices (player_id, kind, listing_id) SELECT asker_id, 'answered', listing_id FROM answered
     )
     SELECT a.*, mm.public_id, mm.display_name FROM answered a JOIN market_members mm ON mm.player_id = a.asker_id`,
    [sellerId, questionId, words.text, listing.id],
  );
  if (rows[0]) return ok(question(rows[0], sellerId));
  // Seen, but answered already: say so; anything else is not there for the seller.
  const seen = await db.query(
    `SELECT q.answer IS NOT NULL AS answered ${FROM} WHERE q.id = $2 AND q.state = 'visible' AND l.hidden_at IS NULL AND NOT l.removed_by_moderation AND ${questionVisibleSql("$1")}`,
    [sellerId, questionId],
  );
  return err(seen.rows[0]?.answered === true ? "already_answered" : "not_found");
}

// Reporting a question or an answer: the reporter must be able to read the
// question, on a listing they can open, except that their own suspension
// doesn't hide it, nor does a block made after it was written. The two are
// reported apart (Task 3 after review), each against the person who wrote
// it: a `question` against its asker, with its body; an `answer` (named by
// its question's id, and only once there is one) against the seller, with
// the answer's words.
async function loadQuestionForReport(db: Db, reporterId: number, id: unknown) {
  if (!isRowId(id)) return null;
  const found = (await db.query(`SELECT listing_id FROM market_questions WHERE id = $1`, [id])).rows[0];
  if (!found) return null;
  const listing = await loadVisibleListing(db, reporterId, Number(found.listing_id), { report: true });
  if (!listing) return null;
  const { rows } = await db.query(`SELECT ${COLUMNS} ${FROM} WHERE q.id = $2 AND ${questionVisibleSql("$1", { report: true })}`, [reporterId, id]);
  return rows[0] ? { row: rows[0], listing } : null;
}

registerReportTarget("question", async (db, reporterId, id) => {
  const found = await loadQuestionForReport(db, reporterId, id);
  if (!found) return null;
  const { row: r, listing } = found;
  return { targetId: Number(r.id), authorId: Number(r.asker_id), clubId: listing.clubId, content: { body: String(r.body) } };
});

registerReportTarget("answer", async (db, reporterId, id) => {
  const found = await loadQuestionForReport(db, reporterId, id);
  if (!found || found.row.answer === null || found.row.answer === undefined) return null;
  const { row: r, listing } = found;
  return { targetId: Number(r.id), authorId: listing.sellerId, clubId: listing.clubId, content: { answer: String(r.answer) } };
});
