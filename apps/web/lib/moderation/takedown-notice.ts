// Telling a person that a moderator took down something of theirs (build sheet item C7; docs/NOTIFICATIONS.md).
//
// One person affects another here: a club's admin or a Luvallplay moderator hides or removes a post, a comment or a
// tag someone wrote, or a club's cover an admin set. The person whose it was is told, once, by the call that took it
// down (lib/moderation/queue.ts `act`, its `onTakenDown`; from the review queues and from the players' app, both
// through `act`): a second action on the same thing changes nothing and tells nobody.
//
// What is said: what was taken down and that it went against the community rules, with the days they have to ask for
// a second look (APPEAL_DAYS). Never who reported it, never the reporter's words, never the moderator's name or note,
// and never the content itself (they wrote it; the notice must not carry it to a lock screen).
//
// Who: the author as the report reads it (a post's, a comment's, a tag's writer; a cover's uploader), a live account,
// and never the moderator who acted. The receiver's blocks and suspensions don't stop it: it is about their own
// content, and a suspended person most of all should know why. kind "social", type "moderated", Inbox only (push
// false: it needs no answer).
//
// Best effort: never throws, and a failure never undoes or fails the action.
import { notifyPlayer, type NotifyInput } from "../notify-player";
import { clubShortName } from "../club-brand";
import { APPEAL_DAYS, type TakenDown } from "./queue.ts";

type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

export type TakedownDeps = {
  notify?: (playerId: number, input: NotifyInput) => Promise<unknown>;
  clubName?: () => string;
};

const WHAT: Record<string, string> = { post: "your post", comment: "your comment", tag: "a tag you added", club_cover: "your club's cover picture" };

/** The notice for one take-down, or null when nobody is to be told. The database is only read. */
export async function takedownNotice(db: Db, what: TakenDown, actorId: number | null, { clubName = clubShortName }: Pick<TakedownDeps, "clubName"> = {}): Promise<{ to: number; input: NotifyInput } | null> {
  const to = what.authorId;
  if (to === null || !Number.isSafeInteger(to) || to < 1 || to === actorId) return null;
  if (!(what.targetType in WHAT)) return null;
  const live = (await db.query(`SELECT 1 FROM players WHERE id = $1 AND deleted_at IS NULL`, [to])).rows[0];
  if (!live) return null;
  let club = clubName();
  let path: string | undefined;
  if (what.targetType === "club_cover") {
    const t = what.clubId ? (await db.query(`SELECT slug, name FROM tenants WHERE id = $1`, [what.clubId])).rows[0] : undefined;
    if (t) {
      club = String(t.name);
      path = `/c/${String(t.slug)}`;
    }
  } else if (what.postId !== undefined && Number.isSafeInteger(what.postId)) {
    path = `/community/posts/${what.postId}`;
  }
  const thing = WHAT[what.targetType];
  return {
    to,
    input: {
      kind: "social",
      type: "moderated",
      clubName: club,
      title: `A moderator took down ${thing}`,
      body: `It went against the community rules. You can ask for a second look within ${APPEAL_DAYS} days.`,
      ...(path ? { path } : {}),
      // Its own group: never replaced by, or replacing, another notice.
      group: `moderated:${what.targetType}:${what.targetId}`,
      push: false,
    },
  };
}

/** Works out and sends the notice for one take-down. Never throws. True when one was sent. */
export async function tellAboutTakedown(db: Db, what: TakenDown, actorId: number | null, deps: TakedownDeps = {}): Promise<boolean> {
  try {
    const notice = await takedownNotice(db, what, actorId, deps);
    if (!notice) return false;
    await (deps.notify ?? notifyPlayer)(notice.to, notice.input);
    return true;
  } catch (err) {
    console.error("[moderation] take-down notice failed:", err instanceof Error ? err.name : "unknown error");
    return false;
  }
}
