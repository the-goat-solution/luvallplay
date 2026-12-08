// A club's admin, or a Luvallplay moderator, takes down someone else's post or comment straight from the players' app
// (build sheet item C7), without waiting for someone to report it. It goes through the EXISTING review queues and
// action log (reports.ts, queue.ts, actions.ts): there is no second way to take content down.
//
// What happens:
// 1. The moderator files a report about it, with a reason, exactly as anyone would (fileReport: the same loaders and
//    gates, the same routing, a child-safety copy kept). A repeat is their open report.
// 2. They act on that report through `act`, as from the review queue: `hide`, never more. Hiding is undone from the
//    queue's handled list (Restore) for 30 days; removing for good, suspending, and switching a person off in the club
//    stay in the admin portal, behind its fresh sign-in code (lib/admin-step-up.ts). So the record is the queue's own:
//    a handled report and a moderation_actions row, with the moderator's account and their club.
// 3. A serious reason (child safety among them) is the platform's to decide, so its report goes to the platform's
//    queue, where a club's admin can't act on it. A club's admin still takes the content out of sight at once (it is
//    hidden and the hide is logged as theirs), and the report stays OPEN for Luvallplay's moderators, who are emailed.
//
// Who may (checked here, on the server, from the database; the app only shows the button):
// - a Luvallplay moderator (platform_admins): any post or comment they can see;
// - an owner or admin of the post's club, when that club is this deployment's and its Moderation module is on (its
//   review queue is open, so the hide can be seen and undone there), and the content's author is neither them nor an
//   owner or admin of that club (a club never judges its own staff: queue.ts ABOUT_STAFF_SQL).
// Content the moderator can't see (or that doesn't exist) is `not_found`; content they can see but may not take down
// is `forbidden` (no oracle: they can see it). Their own content is `not_found`: they delete it as its author.
//
// The person whose it was is told (takedown-notice.ts), through `onTakenDown`, after the answer.
import { isReportReason, severityOf, type ReportReason } from "@luvallplay/core/social";
import { recordAction } from "./actions.ts";
import { act, type TakenDown, type TxDb } from "./queue.ts";
import { fileReport } from "./reports.ts";
import { err, ok, type Result } from "./result.ts";
import type { ModerationSeal } from "./seal.ts";
import { commentVisibleSql } from "../social/comments.ts";
import { isRowId, loadVisiblePost } from "../social/posts.ts";
import type { Env } from "../juniors/switch-rule.ts";

type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

export type RemovalInput = { targetType: "post" | "comment"; targetId: unknown; reason: unknown; details?: string | null };

/** Where this deployment stands: its own club, and whether that club's review queue (Moderation module) is open. */
export type ModeratorContext = { deploymentClubId: number | null; clubQueueOpen: boolean; env?: Env };

/** Who this person may moderate from the app: everywhere (a Luvallplay moderator), or these clubs. */
export type ModeratorScope = { everywhere: boolean; clubIds: number[] };

const STAFF = (club: string, who: string) =>
  `(EXISTS (SELECT 1 FROM club_roles r WHERE r.tenant_id = ${club} AND r.player_id = ${who} AND r.role IN ('owner', 'admin'))
    OR EXISTS (SELECT 1 FROM club_members m WHERE m.tenant_id = ${club} AND m.user_id = ${who} AND m.role IN ('owner', 'admin')))`;

/** Whether `playerId` is a live account that is a Luvallplay moderator, and which clubs they may moderate from the app. */
export async function moderatorScope(db: Db, playerId: number, ctx: ModeratorContext): Promise<ModeratorScope> {
  if (!Number.isSafeInteger(playerId) || playerId < 1) return { everywhere: false, clubIds: [] };
  const club = ctx.deploymentClubId;
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM platform_admins a WHERE a.player_id = $1) AS platform,
            ($2::int IS NOT NULL AND (NOT row_security_active('club_roles') OR app_tenant_id() = $2::int) AND ${STAFF("$2::int", "$1")}) AS club_admin
     FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [playerId, club],
  );
  const r = rows[0];
  if (!r) return { everywhere: false, clubIds: [] };
  return { everywhere: r.platform === true, clubIds: r.club_admin === true && ctx.clubQueueOpen && club !== null ? [club] : [] };
}

/** The content as the moderator sees it now: its author and its club, or null (not theirs to see, gone, or their own). */
async function visibleTarget(db: Db, actorId: number, input: RemovalInput, env: Env): Promise<{ id: number; authorId: number; clubId: number; postId: number } | null> {
  if (!isRowId(input.targetId)) return null;
  if (input.targetType === "post") {
    const post = await loadVisiblePost(db, actorId, input.targetId, { env });
    if (!post || post.mine || post.state !== "visible") return null;
    return { id: post.id, authorId: post.authorId, clubId: post.clubId, postId: post.id };
  }
  const found = (await db.query(`SELECT post_id FROM social_comments WHERE id = $1`, [input.targetId])).rows[0];
  if (!found) return null;
  const post = await loadVisiblePost(db, actorId, Number(found.post_id), { env });
  if (!post) return null;
  const row = (
    await db.query(
      `SELECT c.id, c.author_id FROM social_comments c JOIN social_posts p ON p.id = c.post_id
        WHERE c.id = $2 AND c.state = 'visible' AND c.author_id <> $1 AND ${commentVisibleSql("$1")}`,
      [actorId, input.targetId],
    )
  ).rows[0];
  if (!row) return null;
  return { id: Number(row.id), authorId: Number(row.author_id), clubId: post.clubId, postId: post.id };
}

async function inTransaction<T>(db: TxDb, fn: (tx: Db) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export type RemovalResult = Result<{ reportId: number; serious: boolean; status: "hidden" | "hidden_for_review" }, "not_found" | "forbidden" | "invalid_reason" | "details_too_long" | "invalid">;

/**
 * Takes down (hides) someone else's post or comment, as a moderator, through a report of their own (see the top of
 * the file). `onTakenDown` is called after the commit, for the notice to the author.
 */
export async function removeAsModerator(
  db: TxDb,
  seal: ModerationSeal,
  actorId: number,
  input: RemovalInput,
  ctx: ModeratorContext,
  { onTakenDown }: { onTakenDown?: (what: TakenDown) => void } = {},
): Promise<RemovalResult> {
  const env = ctx.env ?? process.env;
  if (!isReportReason(input.reason)) return err("invalid_reason");
  const reason: ReportReason = input.reason;
  if (input.targetType !== "post" && input.targetType !== "comment") return err("not_found");
  const target = await visibleTarget(db, actorId, input, env);
  if (!target) return err("not_found");

  const scope = await moderatorScope(db, actorId, ctx);
  const asPlatform = scope.everywhere;
  if (!asPlatform) {
    if (!scope.clubIds.includes(target.clubId)) return err("forbidden");
    // A club never judges its own staff: that is the platform's.
    const staff = (await db.query(`SELECT ${STAFF("$1::int", "$2::int")} AS staff`, [target.clubId, target.authorId])).rows[0];
    if (staff?.staff === true) return err("forbidden");
  }

  const filed = await fileReport(db, seal, { reporterId: actorId, targetType: input.targetType, targetId: target.id, reason, details: input.details ?? null, clubId: target.clubId, clubQueue: true });
  if (!filed.ok && filed.code !== "duplicate") return err(filed.code);
  const report = (
    await db.query(`SELECT id, queue, reason FROM content_reports WHERE reporter_id = $1 AND target_type = $2 AND target_id = $3 AND status = 'open' ORDER BY id DESC LIMIT 1`, [
      actorId,
      input.targetType,
      target.id,
    ])
  ).rows[0];
  if (!report) return err("invalid");
  const reportId = Number(report.id);
  const serious = severityOf(isReportReason(report.reason) ? report.reason : reason) === "serious";
  const note = "taken down from the app";

  if (asPlatform || report.queue === "club") {
    const actor = asPlatform ? { playerId: actorId, tenantId: null, platform: true } : { playerId: actorId, tenantId: target.clubId, platform: false };
    const done = await act(db, actor, reportId, "hide", { reason: note, env, ...(onTakenDown ? { onTakenDown } : {}) });
    if (!done.ok) return err(done.code === "forbidden" ? "forbidden" : done.code === "not_found" ? "not_found" : "invalid");
    return ok({ reportId, serious, status: "hidden" });
  }

  // A club's admin, and a report in the platform's queue (a serious reason): out of sight now, logged as the club's
  // hide, and the report stays open for Luvallplay's moderators.
  const table = input.targetType === "post" ? "social_posts" : "social_comments";
  const hidden = await inTransaction(db, async (tx) => {
    const changed = await tx.query(`UPDATE ${table} SET state = 'hidden' WHERE id = $1 AND state IN ('visible', 'held') RETURNING id`, [target.id]);
    if (changed.rows.length === 0) return false;
    await recordAction(tx, { actorId, targetType: input.targetType, targetId: target.id, action: "hide", reason: note, reportId, clubId: target.clubId });
    return true;
  });
  if (!hidden) return err("invalid");
  if (onTakenDown) {
    try {
      onTakenDown({
        targetType: input.targetType,
        targetId: target.id,
        authorId: target.authorId,
        action: "hide",
        postId: target.postId,
        ...(input.targetType === "comment" ? { commentId: target.id } : {}),
        clubId: target.clubId,
      });
    } catch {
      // Telling is best effort.
    }
  }
  return ok({ reportId, serious, status: "hidden_for_review" });
}
