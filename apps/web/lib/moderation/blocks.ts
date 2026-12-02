// One person blocks another (shared by Social and the Marketplace).
//
// A block works both ways: neither sees the other's profile, posts or
// comments, and neither can follow the other. Blocking removes any follow
// between the two, in the same statement as the block.
//
// People are named here by a PUBLIC id, never by account id: a Social one
// (social_profiles.public_id) or a Marketplace one (market_members.public_id),
// both 12 letters and digits; either names the same account, and a block is
// the account's, so it applies in both. A list of blocked people shows
// display names. A block can only be put on someone the blocker can reach:
// - by a Social id: someone whose profile they can see, or who has
//   interacted with them (follows them, or commented on or gave kudos to one
//   of their posts), or whom they met through a post shared with everyone
//   (Community, 0038) that they can see: its author, or someone whose
//   comment on it they can read, whatever their profile's setting;
// - by a Marketplace id: someone who shares a club with the Marketplace on
//   with them (the club's row, through market_clubs_of, AND this deployment's
//   switch), or who has interacted with them (a commitment or a question on
//   one of the blocker's listings, or the blocker on one of theirs).
// Anyone else answers `not_found`, exactly as an id nobody has: blocking
// can't be used to find out whether a hidden profile or member exists.
//
// The list never links the two identities: a block records which public id
// it was made with (user_blocks.blocked_via, 0035), and the list shows the
// person by that identity only. A person without Social never gets a Social
// id or name back, and a block made from the Marketplace is listed by the
// market id and name, even when the blocker can also reach that person's
// Social profile.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { err, ok, type Result } from "./result.ts";
import { isPublicId } from "../social/public-id.ts";
import { profileVisibleSql, socialClubsParam } from "../social/visible.ts";
import { pilotScope } from "../juniors/switch-rule.ts";
import { withPlayerLock, type LockPool } from "../player-lock.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
/** A database that can also give one connection, for a transaction (lib/database.ts's `sql`, a pg Pool). */
export type PairDb = Db & LockPool;
type Env = Record<string, string | undefined>;

/**
 * Runs `fn` in a short transaction that holds the lock of these two people
 * as a pair. Blocking and following both write through here, so for one pair
 * they happen one after the other, each seeing what the other committed: a
 * follow can't be written across a block made at the same moment.
 *
 * The lock is withPlayerLock's (lib/player-lock.ts), on the lower of the two
 * ids, so it is the same whichever way round the two are named. It must not
 * be called inside another withPlayerLock (locks don't nest; it throws).
 */
export function withPairLock<T>(db: PairDb, a: number, b: number, fn: (tx: Db) => Promise<T>): Promise<T> {
  if (typeof (db as Partial<LockPool>)?.connect !== "function") throw new Error("withPairLock: the database must be able to give a connection (connect()), for the transaction.");
  return withPlayerLock(db, Math.min(a, b), "social.pair", fn);
}

// Postgres: "deadlock detected".
const DEADLOCK = "40P01";
const BLOCK_TRIES = 3;

export type BlockedPerson = { publicId: string; displayName: string; blockedAt: string };

/** Which public id a block was made with (user_blocks.blocked_via). */
export type BlockedVia = "social" | "market";

/**
 * No block made in a club (player_blocks: a player's card or an Arena card,
 * lib/moderation/club-content.ts) stands between the accounts in `a` and
 * `b`, either way round. `a` and `b` are SQL the caller has already checked
 * (a parameter or a column), and `alias` a table alias not used around it.
 *
 * A person who blocks someone from their card means "I don't want to see
 * this person or hear from them": it must also hold in the feed, or their
 * posts and comments stay in front of the blocker and they can still comment
 * on the blocker's posts. Both tables name people by account id
 * (players.id), so the two are compared as they are. Inside Social and the
 * Marketplace it works both ways, as a block made there does.
 *
 * player_blocks is a club's table. Under row-level security the connection
 * sees its own club's rows only, so a block applies where it was made; a
 * connection that sees every club's rows (TENANT_SCOPE=off) applies them
 * all, which only ever hides more. The table (migration 0029) is older than
 * everything these gates already read (posts' visibility is 0038).
 */
export function noClubBlockSql(a: string, b: string, alias: string): string {
  return `NOT EXISTS (SELECT 1 FROM player_blocks ${alias} WHERE (${alias}.blocker_id = ${a} AND ${alias}.blocked_id = ${b}) OR (${alias}.blocker_id = ${b} AND ${alias}.blocked_id = ${a}))`;
}

/**
 * A feed query's condition that the row's author and the viewer haven't
 * blocked each other: in Social or the Marketplace (user_blocks) or from a
 * card in a club (player_blocks, noClubBlockSql). `viewerParam` is a query
 * parameter ("$1") and `authorColumn` a column ("p.author_id"); anything
 * else throws, so text from a request can never reach the SQL through here.
 */
export function notBlockedSql(viewerParam: string, authorColumn: string): string {
  if (!/^\$[1-9][0-9]*$/.test(viewerParam)) throw new Error(`notBlockedSql: "${viewerParam}" is not a parameter like $1.`);
  if (!/^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/.test(authorColumn)) throw new Error(`notBlockedSql: "${authorColumn}" is not a column.`);
  return `(NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blocker_id = ${viewerParam} AND ub.blocked_id = ${authorColumn}) OR (ub.blocker_id = ${authorColumn} AND ub.blocked_id = ${viewerParam}))
     AND ${noClubBlockSql(viewerParam, authorColumn, "cb")})`;
}

/** Whether either of the two has blocked the other. The same answer whichever way round they are given. */
export async function blockedEitherWay(db: Db, a: number, b: number): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM user_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1`,
    [a, b],
  );
  return rows.length > 0;
}

/**
 * The query parameter that says which clubs this deployment lets have the
 * Marketplace: null for every club, or the pilot clubs' ids (empty: none).
 */
function marketClubsParam(env: Env): number[] | null {
  const scope = pilotScope("marketplace", env);
  return scope === "all" ? null : scope;
}

/**
 * The person in `targetColumn` interacted with the blocker in `blockerParam`
 * on Social: follows them, or commented on or gave kudos to one of their posts.
 */
function socialInteractedSql(blockerParam: string, targetColumn: string): string {
  return `(EXISTS (SELECT 1 FROM social_follows f WHERE f.follower_id = ${targetColumn} AND f.followee_id = ${blockerParam})
         OR EXISTS (SELECT 1 FROM social_comments c JOIN social_posts po ON po.id = c.post_id WHERE c.author_id = ${targetColumn} AND po.author_id = ${blockerParam})
         OR EXISTS (SELECT 1 FROM social_kudos k JOIN social_posts po ON po.id = k.post_id WHERE k.player_id = ${targetColumn} AND po.author_id = ${blockerParam}))`;
}

/**
 * The Marketplace member in `mm` is someone the blocker in `blockerParam`
 * can reach there: they share a club with the Marketplace on (its row and
 * this deployment's switch, `clubsParam`), or one committed to or asked on
 * a listing of the other's, either way round.
 */
function marketReachSql(blockerParam: string, clubsParam: string): string {
  return `(EXISTS (SELECT 1 FROM market_clubs_of(${blockerParam}) AS a(c) JOIN market_clubs_of(mm.player_id) AS t(c) USING (c)
                 WHERE ${clubsParam}::int[] IS NULL OR c = ANY(${clubsParam}::int[]))
         OR EXISTS (SELECT 1 FROM market_commitments mc JOIN market_listings ml ON ml.id = mc.listing_id
                    WHERE (mc.buyer_id = mm.player_id AND ml.seller_player_id = ${blockerParam}) OR (mc.buyer_id = ${blockerParam} AND ml.seller_player_id = mm.player_id))
         OR EXISTS (SELECT 1 FROM market_questions mq JOIN market_listings ml ON ml.id = mq.listing_id
                    WHERE (mq.asker_id = mm.player_id AND ml.seller_player_id = ${blockerParam}) OR (mq.asker_id = ${blockerParam} AND ml.seller_player_id = mm.player_id)))`;
}

/**
 * The account behind a public id (Social or Marketplace) that `blockerId`
 * may block: someone they already blocked (so a repeat is the same answer),
 * or someone they can reach under that id (see the top of the file). Never
 * themselves, never a deleted account. Null for everyone else. One
 * statement, so two blocks of the same person at once both see the same state.
 */
async function blockable(db: Db, blockerId: number, publicId: string, env: Env): Promise<{ id: number; via: BlockedVia } | null> {
  const already = (column: string) => `EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = $1 AND b.blocked_id = ${column})`;
  // Loaded here, not at the top: lib/social/posts.ts and comments.ts import this file.
  const [{ postVisibleSql }, { commentVisibleSql }, { socialClubIdsDespiteSuspension }] = await Promise.all([import("../social/posts.ts"), import("../social/comments.ts"), import("../social/access.ts")]);
  // Community (0038): someone met through a post shared with everyone, theirs or one they commented on, that the
  // blocker can see by the same gate as every read (postVisibleSql, commentVisibleSql), even when their profile is
  // for their own clubs only. The blocker's clubs as Social reads them, a suspension aside (blocking stays open).
  const metThroughEveryonePost = `EXISTS (SELECT 1 FROM social_posts p
         JOIN players a ON a.id = p.author_id AND a.deleted_at IS NULL
         JOIN social_profiles sp ON sp.player_id = p.author_id
         WHERE p.visibility = 'everyone'
           AND (p.author_id = tgt.id OR EXISTS (SELECT 1 FROM social_comments c WHERE c.post_id = p.id AND c.author_id = tgt.id AND ${commentVisibleSql("$1")}))
           AND ${postVisibleSql("$1", "$5", "$3")})`;
  const { rows } = await db.query(
    `SELECT t.player_id, t.via
     FROM (SELECT sp.player_id, 'social' AS via FROM social_profiles sp CROSS JOIN LATERAL (SELECT sp.player_id AS id) tgt
           WHERE sp.public_id = $2 AND (${already("sp.player_id")} OR ${socialInteractedSql("$1", "sp.player_id")} OR ${profileVisibleSql("$1", "$3")} OR ${metThroughEveryonePost})
           UNION ALL
           SELECT mm.player_id, 'market' AS via FROM market_members mm
           WHERE mm.public_id = $2 AND (${already("mm.player_id")} OR ${marketReachSql("$1", "$4")})) t
     JOIN players p ON p.id = t.player_id AND p.deleted_at IS NULL
     WHERE t.player_id <> $1
     LIMIT 1`,
    [blockerId, publicId, socialClubsParam(env), marketClubsParam(env), await socialClubIdsDespiteSuspension(db, blockerId, env)],
  );
  return rows[0] ? { id: Number(rows[0].player_id), via: rows[0].via === "market" ? "market" : "social" } : null;
}

/**
 * Blocks the person with this public id (Social or Marketplace) and removes
 * any follow between the two, recording which kind of id it was made with.
 * Doing it again, by either id, changes nothing and answers the same: the
 * block keeps the identity it was first made with. `not_found` for
 * an id nobody has, a person the blocker can't see and who never interacted
 * with them, the blocker themselves, and a blocker that isn't an account.
 */
export async function block(db: PairDb, blockerId: number, publicId: unknown, { env = process.env }: { env?: Env } = {}): Promise<Result<null, "not_found">> {
  if (!Number.isInteger(blockerId) || !isPublicId(publicId)) return err("not_found");
  const target = await blockable(db, blockerId, publicId, env);
  if (target === null) return err("not_found");
  const { id: blockedId, via } = target;
  // Behind the pair's lock: a follow of the same two has either committed (and goes here) or waits and then sees the block.
  const write = () =>
    withPairLock(db, blockerId, blockedId, async (tx) => {
      await tx.query(
        `WITH blocked AS (
           INSERT INTO user_blocks (blocker_id, blocked_id, blocked_via) VALUES ($1, $2, $3) ON CONFLICT (blocker_id, blocked_id) DO NOTHING
         )
         DELETE FROM social_follows WHERE (follower_id = $1 AND followee_id = $2) OR (follower_id = $2 AND followee_id = $1)`,
        [blockerId, blockedId, via],
      );
    });
  for (let attempt = 1; ; attempt++) {
    try {
      await write();
      return ok(null);
    } catch (e) {
      const code = (e as { code?: string } | null)?.code;
      // An account that isn't there (or went between the two statements): the same answer as any other missing person.
      if (code === "23503") return err("not_found");
      // A deadlock with one of the two deleting their account at this moment (lib/social/data-rights.ts takes the
      // same rows the other way round): the loser has written nothing and goes again.
      if (code !== DEADLOCK || attempt >= BLOCK_TRIES) throw e;
    }
  }
}

/**
 * Lifts the blocker's own block of the person with this public id, Social or
 * Marketplace. Always
 * the same answer, whether or not there was one: it says nothing about who
 * exists. The other person's block of the blocker, if any, stays. It only
 * needs the person's profile or membership row, not that the blocker can
 * still see it: a suspended or out-of-sight person can be unblocked.
 */
export async function unblock(db: Db, blockerId: number, publicId: unknown): Promise<Result<null, never>> {
  if (Number.isInteger(blockerId) && isPublicId(publicId)) {
    await db.query(
      `DELETE FROM user_blocks b
       WHERE b.blocker_id = $1
         AND b.blocked_id IN (SELECT sp.player_id FROM social_profiles sp WHERE sp.public_id = $2
                              UNION ALL SELECT mm.player_id FROM market_members mm WHERE mm.public_id = $2)`,
      [blockerId, publicId],
    );
  }
  return ok(null);
}

/**
 * The people this person has blocked, newest first, by display name and
 * public id (so each can be unblocked). A suspended or out-of-sight person is
 * still listed; a deleted account is not. (Deleting an account removes its
 * profile and its blocks both ways: lib/social/data-rights.ts, Task 6.)
 *
 * Which identity: the one the block was made with (user_blocks.blocked_via),
 * and only that one, so the list never links a Marketplace identity to a
 * Social profile, whatever else the blocker can see.
 * - Made by a Marketplace id: the person's Marketplace id and name.
 * - Made by a Social id: the person's Social id and name, to a blocker who
 *   has Social (a profile, and a club with Social on under this deployment's
 *   switch), even if the profile has since gone out of sight, so the block
 *   can still be lifted. A blocker who has lost Social isn't told it (they
 *   can again when they have Social).
 * - Otherwise nothing.
 * Never a real name: display names are the ones each person chose.
 */
export async function listBlocked(db: Db, playerId: number, { env = process.env }: { env?: Env } = {}): Promise<BlockedPerson[]> {
  if (!Number.isInteger(playerId)) return [];
  const { rows } = await db.query(
    `WITH me AS (
       SELECT EXISTS (SELECT 1 FROM social_profiles s WHERE s.player_id = $1)
          AND EXISTS (SELECT 1 FROM social_clubs_of($1) AS vc(c) WHERE $2::int[] IS NULL OR vc.c = ANY($2::int[])) AS social
     )
     SELECT b.created_at, b.blocked_via, sp.public_id AS social_id, sp.display_name AS social_name, mm.public_id AS market_id, mm.display_name AS market_name,
            me.social AS has_social
     FROM user_blocks b
     CROSS JOIN me
     JOIN players p ON p.id = b.blocked_id AND p.deleted_at IS NULL
     LEFT JOIN social_profiles sp ON sp.player_id = b.blocked_id
     LEFT JOIN market_members mm ON mm.player_id = b.blocked_id
     WHERE b.blocker_id = $1 ORDER BY b.created_at DESC, b.blocked_id LIMIT 500`,
    [playerId, socialClubsParam(env)],
  );
  const listed: BlockedPerson[] = [];
  for (const r of rows) {
    const blockedAt = new Date(r.created_at as string | Date).toISOString();
    const social = r.social_id !== null && r.social_id !== undefined;
    const market = r.market_id !== null && r.market_id !== undefined;
    if (r.blocked_via === "market") {
      if (market) listed.push({ publicId: String(r.market_id), displayName: String(r.market_name), blockedAt });
    } else if (social && r.has_social === true) listed.push({ publicId: String(r.social_id), displayName: String(r.social_name), blockedAt });
  }
  return listed;
}
