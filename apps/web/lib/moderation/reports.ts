// Reports: a person tells the moderators about a profile, a post or a
// comment (later a listing or a question). Shared by Social and the
// Marketplace. Table content_reports, migration 0024.
//
// Rules of this file:
// - A target is loaded through the same gate the reporter would view it
//   with (lib/social/visible.ts for a profile). One they can't see, one that
//   doesn't exist, their own, and a kind of target nothing is registered
//   for all answer the same `not_found`: reporting can't be used to find out
//   whether something hidden exists. Two exceptions, for reporting only
//   (each loader's `report` option): a block between the reporter and the
//   target's author doesn't hide it (a harasser who blocks first can still
//   be reported, and the blocker can report the person they blocked), and
//   the reporter's own suspension doesn't either (a suspension doesn't close
//   reporting). Everything else that hides a target still does.
// - Each kind of target has a loader (registerReportTarget). Profiles are
//   registered here; posts and comments register theirs (Social, Task 4), as
//   do listings and questions (the Marketplace).
// - The row names the target by type and id and holds no content. For a
//   profile the id stored is the account's (what a moderator's action is
//   about, and what stays when the profile is deleted); people send and see
//   the public id only.
// - The reporter's own words are cleaned (as all text is), limited to 1,000
//   characters, and stored only sealed, bound to the report's id
//   (lib/moderation/seal.ts). With no key they are not stored at all, and
//   the report is still taken.
// - Routing. A serious reason (@luvallplay/core/social) is due in 12 hours
//   and goes to the platform's queue; the others are due in 24 and go to the
//   queue of the club the target is in. A report also goes to the platform
//   when the target is in no one club, when it is about an owner or admin of
//   that club, and when that club's roles can't be read from here (the app's
//   role sees one club's roles; a report is never left to a club that the
//   person reported may be moderating). For a club's own content (an Arena
//   note, a pair's name, a player's photo, a Gallery photo:
//   lib/moderation/club-content.ts) "about" is everyone it may be about (both
//   of a pair), and a report made in a club whose own queue isn't open
//   (`clubQueue: false`, its Moderation module off) goes to the platform. So
//   does every report about a player's photo (`platformOnly`): it is the
//   same picture in every club, so only Luvallplay's moderators decide it.
// - One open report per reporter per target. A repeat is `duplicate` (the
//   app shows it as success), also when two arrive at once. A repeat that is
//   no more serious changes nothing. One that is more serious (a serious
//   reason on a normal report; child_safety on anything else) raises the
//   open report in place, so a child-safety report can't be lost behind an
//   earlier "spam": see fileReport.
// - A `child_safety` report also keeps evidence: a sealed copy of the
//   content as it was, and the author's account id (moderation_evidence),
//   written by the same statement as the report (or, for a report raised to
//   child_safety, right after it is raised). It stands when the content
//   and the account are deleted. With no key no copy can be kept (it is
//   never stored plain): the report is taken without one, and the system
//   check shows MODERATION_KEKS red.
// - Nobody is suspended by a report or by a number of reports, and nothing
//   is hidden by one report. A moderator decides. One exception, the
//   Marketplace's (its plan, Task 6): a kind of target may register an
//   `afterFiled` step, run after each new report is written. The listing's
//   hides a listing once three different people with the Marketplace have
//   reported it within 24 hours (lib/marketplace/visible.ts); the reports
//   stay open, and a moderator then confirms (hide) or restores it.
// - A prohibited-item or scam report on a listing goes first in its queue,
//   due in 12 hours, without becoming serious (isUrgentReport,
//   @luvallplay/core/social): a player's listing stays its club's to judge.
// - Nothing here logs a report's words, the content, or a person.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share
// it. The report and its evidence are one statement, so it is all or nothing
// on a pool too.
import { SOCIAL_LIMITS, TARGET_TYPES, cleanText, dueBy, isReportReason, isUrgentReport, reportDueHours, severityOf, type ReportReason, type TargetType } from "@luvallplay/core/social";
import { loadVisibleProfile } from "../social/visible.ts";
import { err, ok, type Result } from "./result.ts";
import type { ModerationSeal } from "./seal.ts";
import { dropModerationDue } from "./next-due.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/** What a loader says about a target the reporter may see. */
export type ReportTarget = {
  /** The id stored on the report: a post's or comment's own; for a profile, the account's. */
  targetId: number;
  /** The account that wrote it (for a profile, whose it is). Null when there is none. */
  authorId: number | null;
  /** The club whose space it is in. Null: no one club's. */
  clubId: number | null;
  /** Its words as they are now, by field. Kept (sealed) only for a child-safety report. */
  content: Record<string, string | null>;
  /**
   * Everyone it may be about, for the routing (a report about a club's owner
   * or admin goes to the platform). Defaults to the author alone. An Arena
   * pair's name names both of the pair: which of them chose it isn't kept.
   */
  people?: number[];
  /**
   * Only Luvallplay's moderators may decide it, whatever the reason: it is
   * the same thing in every club (a player's photo), so one club's admins
   * must not take it down for all.
   */
  platformOnly?: boolean;
};

/** Where the report is being made: the club whose screen it came from (club content), or none (Social). */
export type ReportContext = { clubId: number | null };

/**
 * Loads one kind of target for a reporter, through the gate they would view
 * it with. `id` is whatever the person sent (not yet checked). Null when it
 * doesn't exist or they can't see it, without saying which.
 */
export type TargetLoader = (db: Db, reporterId: number, id: unknown, context: ReportContext) => Promise<ReportTarget | null>;

/**
 * A step run after a new report on this kind of target is written (not
 * after a repeat): `targetId` as stored on the report. It must not throw for
 * anything a person did; if it throws anyway, the report still stands and
 * the error is logged without words.
 */
export type AfterFiled = (db: Db, filed: { reportId: number; targetId: number }) => Promise<void>;

/** A row id sent as text ("12"). */
const ROW_ID_TEXT = /^[1-9][0-9]{0,15}$/;

/**
 * The target id as the app sends it, ready for its loader. A post's, a comment's or a listing's number may come as text
 * and becomes a number. A profile (a public id), a tag ("post:12") and a club's cover (the club's SLUG) stay text: a
 * club whose slug is only digits ("2024") must stay "2024", or its cover could never be reported (C7 security pass).
 */
export function reportTargetId(targetType: string, targetId: string | number): string | number {
  if (targetType === "profile" || targetType === "tag" || targetType === "club_cover") return targetId;
  return typeof targetId === "string" && ROW_ID_TEXT.test(targetId) ? Number(targetId) : targetId;
}

const loaders = new Map<TargetType, TargetLoader>();
const afterFiled = new Map<TargetType, AfterFiled>();

/** Sets (or, with null, removes) the loader for one kind of target, and its optional step after a report is filed. */
export function registerReportTarget(type: TargetType, loader: TargetLoader | null, options: { afterFiled?: AfterFiled } = {}): void {
  if (!(TARGET_TYPES as readonly unknown[]).includes(type)) throw new Error(`registerReportTarget: "${String(type)}" is not a kind of target.`);
  if (loader) loaders.set(type, loader);
  else loaders.delete(type);
  if (loader && options.afterFiled) afterFiled.set(type, options.afterFiled);
  else afterFiled.delete(type);
}

const HOUR = 60 * 60 * 1000;

/**
 * A profile, by its public id. Its club is one the two people share with
 * Social on: this deployment's own when it is one of them, else the first.
 * A profile seen only because it is open to everyone is in no club.
 */
const loadProfileTarget: TargetLoader = async (db, reporterId, publicId) => {
  const profile = await loadVisibleProfile(db, reporterId, publicId, process.env, { report: true });
  if (!profile) return null;
  // The clubs the gate itself says the two share (so never one this deployment doesn't let have Social).
  const { rows } = await db.query(
    `SELECT c AS club_id FROM unnest($1::int[]) AS c ORDER BY (c = app_tenant_id()) DESC NULLS LAST, c LIMIT 1`,
    [profile.sharedClubIds],
  );
  return {
    targetId: profile.playerId,
    authorId: profile.playerId,
    clubId: rows[0] ? Number(rows[0].club_id) : null,
    content: { displayName: profile.displayName, bio: profile.bio },
  };
};
registerReportTarget("profile", loadProfileTarget);

export type ReportInput = {
  reporterId: number;
  targetType: TargetType;
  /** As the person sent it: a profile's public id, a post's or comment's number. */
  targetId: unknown;
  reason: ReportReason;
  details?: string | null;
  /** The club the report is made in (a club's own content: lib/moderation/club-content.ts). Social's targets don't use it. */
  clubId?: number | null;
  /**
   * Whether that club's own review queue is open (its Moderation module on).
   * False: every report goes to the platform's queue, so none waits where no
   * one can see it. Default true.
   */
  clubQueue?: boolean;
};

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

/** Whether `reason` asks more of the moderators than the open report's `current` does: serious over normal, child_safety over everything. */
function moreSerious(reason: ReportReason, current: unknown): boolean {
  if (!isReportReason(current)) return false;
  if (reason === "child_safety") return current !== "child_safety";
  return severityOf(reason) === "serious" && severityOf(current) !== "serious";
}

/**
 * Files a report.
 *
 * `duplicate` when this person already has an open report on the same
 * target. A repeat that is no more serious changes nothing. A repeat that IS
 * more serious (a serious reason on a normal report; child_safety on
 * anything else) is not swallowed: the open report is raised in place (the
 * new reason, serious, the platform's queue, due no later than 12 hours from
 * now, the new words if any were given) and, for child_safety, the evidence
 * is kept. The answer is still `duplicate`: for the person it is the report
 * they already made.
 *
 * A malformed key list throws (the system is broken), and does so before the
 * target is looked at, so the error says nothing about the target. A missing
 * key list doesn't throw.
 */
export async function fileReport(db: Db, seal: ModerationSeal, input: ReportInput): Promise<Result<{ id: number }, "not_found" | "duplicate" | "invalid_reason" | "details_too_long">> {
  // What the person typed is checked first, and says nothing about the target.
  if (!isReportReason(input.reason)) return err("invalid_reason");
  // A new or more serious report brings the deadlines job's next moment closer: the cached one is dropped
  // (lib/moderation/next-due.ts). Before the writes, so no path past here can skip it.
  dropModerationDue();
  const reason = input.reason;
  const cleaned = cleanText(input.details, SOCIAL_LIMITS.reportDetails);
  if (!cleaned.ok && cleaned.code === "too_long") return err("details_too_long");
  const details = cleaned.ok ? cleaned.text : null;
  // The key list next, whatever the target turns out to be.
  const canSeal = seal.available();

  if (!isId(input.reporterId)) return err("not_found");
  const load = loaders.get(input.targetType);
  const target = load ? await load(db, input.reporterId, input.targetId, { clubId: isId(input.clubId) ? input.clubId : null }) : null;
  if (!target || !isId(target.targetId) || target.authorId === input.reporterId) return err("not_found");

  const severity = severityOf(reason);
  const people = (target.people ?? (target.authorId === null ? [] : [target.authorId])).filter(isId);
  // A club's own queue only when it is open and the target is the club's alone to decide.
  const clubQueueOpen = input.clubQueue !== false && target.platformOnly !== true;
  const sealedDetails = (reportId: number) => (details !== null && canSeal ? seal.seal(reportId, details) : null);
  const sealedEvidence = (reportId: number) =>
    reason === "child_safety" && canSeal ? seal.sealEvidence(reportId, JSON.stringify({ targetType: input.targetType, targetId: target.targetId, content: target.content })) : null;

  // Twice at most: a second pass only when the open report this one ran into was closed in between.
  for (let attempt = 0; attempt < 3; attempt++) {
    const open = (
      await db.query(`SELECT id, reason FROM content_reports WHERE reporter_id = $1 AND target_type = $2 AND target_id = $3 AND status = 'open' LIMIT 1`, [
        input.reporterId,
        input.targetType,
        target.targetId,
      ])
    ).rows[0];
    if (open) {
      const openId = Number(open.id);
      if (moreSerious(reason, open.reason)) {
        // The row is checked again as it is written: of two repeats at once, the more serious one stands.
        await db.query(
          `UPDATE content_reports
           SET reason = $2, severity = 'serious', queue = 'platform', due_at = LEAST(due_at, $3::timestamptz), details_sealed = COALESCE($4::text, details_sealed)
           WHERE id = $1 AND status = 'open' AND (severity <> 'serious' OR ($2 = 'child_safety' AND reason <> 'child_safety'))`,
          [openId, reason, dueBy(new Date(), "serious"), sealedDetails(openId)],
        );
      } else if (isUrgentReport(input.targetType, reason) && isReportReason(open.reason) && !isUrgentReport(input.targetType, open.reason) && severityOf(open.reason) !== "serious") {
        // A scam or prohibited item named on a listing they'd reported for something milder: first in the queue, 12 hours.
        await db.query(
          `UPDATE content_reports SET reason = $2, due_at = LEAST(due_at, $3::timestamptz), details_sealed = COALESCE($4::text, details_sealed)
           WHERE id = $1 AND status = 'open' AND severity = 'normal' AND reason NOT IN ('prohibited_item', 'scam')`,
          [openId, reason, new Date(Date.now() + reportDueHours(input.targetType, reason) * HOUR), sealedDetails(openId)],
        );
      }
      // A child_safety report without its copy gets one: after being raised, or when the key wasn't there before.
      const evidence = sealedEvidence(openId);
      if (evidence !== null) {
        await db.query(
          `INSERT INTO moderation_evidence (report_id, sealed, author_player_id)
           SELECT r.id, $2, $3::int FROM content_reports r WHERE r.id = $1 AND r.status = 'open' AND r.reason = 'child_safety'
           ON CONFLICT (report_id) DO NOTHING`,
          [openId, evidence, target.authorId],
        );
      }
      return err("duplicate");
    }

    // The id first: what is sealed is bound to it.
    const id = Number((await db.query(`SELECT nextval('content_reports_id_seq') AS id`)).rows[0].id);
    const createdAt = new Date();
    let rows: Record<string, unknown>[];
    try {
      ({ rows } = await db.query(
        `WITH about AS (
           SELECT $5::int AS club_id,
                  NOT $14::boolean OR ($5::int IS NOT NULL AND cardinality($13::int[]) > 0 AND (
                       (row_security_active('club_roles') AND app_tenant_id() IS DISTINCT FROM $5::int)
                    OR EXISTS (SELECT 1 FROM club_roles r WHERE r.tenant_id = $5::int AND r.player_id = ANY($13::int[]) AND r.role IN ('owner', 'admin'))
                    OR EXISTS (SELECT 1 FROM club_members m WHERE m.tenant_id = $5::int AND m.user_id = ANY($13::int[]) AND m.role IN ('owner', 'admin'))
                  )) AS not_for_the_club
         ), report AS (
           INSERT INTO content_reports (id, reporter_id, target_type, target_id, club_id, reason, severity, queue, details_sealed, due_at, created_at)
           SELECT $1::bigint, $2::int, $3::text, $4::bigint, about.club_id, $6::text, $7::text,
                  CASE WHEN $7::text = 'serious' OR about.club_id IS NULL OR about.not_for_the_club THEN 'platform' ELSE 'club' END,
                  $8::text, $9::timestamptz, $10::timestamptz
           FROM about
           ON CONFLICT (reporter_id, target_type, target_id) WHERE status = 'open' DO NOTHING
           RETURNING id
         ), kept AS (
           INSERT INTO moderation_evidence (report_id, sealed, author_player_id)
           SELECT report.id, $11::text, $12::int FROM report WHERE $11::text IS NOT NULL
           RETURNING report_id
         )
         SELECT report.id, (SELECT count(*) FROM kept) AS kept FROM report`,
        [
          id,
          input.reporterId,
          input.targetType,
          target.targetId,
          target.clubId,
          reason,
          severity,
          sealedDetails(id),
          new Date(createdAt.getTime() + reportDueHours(input.targetType, reason) * HOUR),
          createdAt,
          sealedEvidence(id),
          target.authorId,
          people,
          clubQueueOpen,
        ],
      ));
    } catch (e) {
      // The reporter is no account (their foreign key): the same answer as anything else that isn't there.
      if ((e as { code?: string }).code === "23503" && (e as { constraint?: string }).constraint === "content_reports_reporter_id_fkey") return err("not_found");
      throw e;
    }
    if (rows.length) {
      const after = afterFiled.get(input.targetType);
      if (after) {
        try {
          await after(db, { reportId: id, targetId: target.targetId });
        } catch (e) {
          const code = (e as { code?: unknown } | null)?.code;
          console.error(`[moderation] the step after report:${id} failed (${typeof code === "string" ? code.slice(0, 40) : e instanceof Error ? e.name : "unknown"})`);
        }
      }
      return ok({ id });
    }
    // Nothing written: another request of theirs got there first. Round again, to raise that one if this is more serious.
  }
  return err("duplicate");
}
