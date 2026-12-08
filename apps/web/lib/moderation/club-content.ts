// Report and block outside Social (store launch U7, Apple guideline 1.2):
// wherever another player's words or pictures appear in a club's own
// screens. Shares Social's reports, queues and action log
// (lib/moderation/reports.ts, queue.ts); blocks here are a club's own
// (player_blocks, migration 0029).
//
// What can be reported, each by a number, and only from inside its club:
// - arena_note     an Arena challenge's note, by the challenge's id; about
//                  the player who posted it.
// - pair_name      an Arena pair's name, by the pair's id; about both of the
//                  pair (which of them named it isn't kept).
// - avatar         a player's photo, by the account's id; only of someone
//                  in the club whose card the reporter could open (not
//                  hidden from the leaderboard). Always Luvallplay's
//                  moderators' to decide (platformOnly): it is the same
//                  picture in every club the player is in.
// - gallery_photo  an approved Gallery photo, by its id.
//
// Rules of this file:
// - Every query names the club (the `clubId` of the screen asked from, which
//   the route takes from the deployment), and row-level security narrows it
//   again under TENANT_SCOPE=enforce. The reporter, or the blocker, must be
//   an active member of that club.
// - Anything else (another club's, your own, one with no note or name or
//   photo, one under review, an id nobody has, not an id) is `not_found`,
//   alike, as reports.ts answers.
// - A block here is one way and quiet: the blocker no longer sees the other
//   player's challenge notes, pair name or photo in this club. Names and
//   ranks stay: who someone is isn't something they wrote. Nobody is told.
//   Only someone the blocker can already see can be blocked (SEEN below), so
//   blocking can't find hidden or former members; and the list of blocks
//   names only people who are still seen. A Social block (user_blocks) works
//   both ways, so both of its two are hidden from each other here too; only
//   its blocker can lift it, in Social.
// - Hiding is done on the way out (hideInArena, hideOnBoard, hideOnCard),
//   on a copy: the Arena's world and the board are cached and shared by
//   every viewer.
//
// Takes a small `Db`, like reports.ts, so tests and scripts share it.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import { BOARD_FEED_RESULTS, BOARD_MINE_RESULTS, BOARD_STATUSES_FOR_EVERYONE, BOARD_STATUSES_FOR_PLAYERS } from "../arena-board-rules.ts";
import { registerReportTarget, type Db, type TargetLoader } from "./reports.ts";
import { isMissingTable } from "./optional-table.ts";
import { err, ok, type Result } from "./result.ts";

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;

/** An active member of club $club, who is a live account. */
const MEMBER = (who: string, club: string) =>
  `EXISTS (SELECT 1 FROM club_members cm JOIN players cp ON cp.id = cm.user_id AND cp.deleted_at IS NULL
           WHERE cm.tenant_id = ${club} AND cm.user_id = ${who} AND cm.status = 'active')`;

const list = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(", ");

/**
 * Player `p` (the players row's alias) is someone member `viewer` already
 * sees in club `club`: a live account that is an active member shown on the
 * leaderboard (as the player card is), or one the Arena board shows them, by
 * the board's own rules (lib/arena-board-rules.ts, as lib/arena-state.ts
 * builds it): in a pair that hasn't ended, in an open or live challenge, in
 * one of the viewer's own challenges under way, in one of the feed's most
 * recent completed games, or in one of the viewer's own most recent ones. Not someone who only ever played long ago, or
 * whose pair ended: the board names them nowhere.
 */
const SEEN = (p: string, club: string, viewer: string) =>
  `(${p}.deleted_at IS NULL AND (
     (${p}.leaderboard_visible AND EXISTS (SELECT 1 FROM club_members sm WHERE sm.tenant_id = ${club} AND sm.user_id = ${p}.id AND sm.status = 'active'))
     OR EXISTS (SELECT 1 FROM arena_pairs sa WHERE sa.tenant_id = ${club} AND sa.ended_at IS NULL AND ${p}.id IN (sa.player_low, sa.player_high))
     OR EXISTS (SELECT 1 FROM arena_challenges sc WHERE sc.tenant_id = ${club} AND ${p}.id IN (sc.p1, sc.p2, sc.a1, sc.a2)
                AND (sc.status IN (${list(BOARD_STATUSES_FOR_EVERYONE)})
                  OR (sc.status IN (${list(BOARD_STATUSES_FOR_PLAYERS)}) AND ${viewer} IN (sc.p1, sc.p2, sc.a1, sc.a2))
                  OR sc.id IN (SELECT fc.id FROM arena_challenges fc
                               WHERE fc.tenant_id = ${club} AND fc.status = 'completed' AND fc.accepting_pair IS NOT NULL
                               ORDER BY fc.completed_at DESC NULLS LAST, fc.id DESC LIMIT ${BOARD_FEED_RESULTS})
                  OR (sc.status = 'completed' AND ${viewer} IN (sc.p1, sc.p2, sc.a1, sc.a2)
                      AND sc.id IN (SELECT mc.id FROM arena_challenges mc
                                    WHERE mc.tenant_id = ${club} AND mc.status = 'completed' AND mc.accepting_pair IS NOT NULL
                                      AND ${viewer} IN (mc.p1, mc.p2, mc.a1, mc.a2)
                                    ORDER BY mc.completed_at DESC NULLS LAST, mc.id DESC LIMIT ${BOARD_MINE_RESULTS}))))))`;

/** The loaders' common start: a number, a club, a reporter. */
function loader(load: (db: Db, reporterId: number, id: number, clubId: number) => Promise<Awaited<ReturnType<TargetLoader>>>): TargetLoader {
  return async (db, reporterId, id, { clubId }) => (isId(id) && isId(clubId) && isId(reporterId) ? load(db, reporterId, id, clubId) : null);
}

registerReportTarget(
  "arena_note",
  loader(async (db, reporterId, id, clubId) => {
    const row = (
      await db.query(
        `SELECT c.id, c.posted_by, c.note FROM arena_challenges c
         WHERE c.id = $2 AND c.tenant_id = $3 AND c.note IS NOT NULL AND btrim(c.note) <> '' AND ${MEMBER("$1", "$3")}`,
        [reporterId, id, clubId],
      )
    ).rows[0];
    return row ? { targetId: Number(row.id), authorId: Number(row.posted_by), clubId, content: { note: String(row.note) } } : null;
  }),
);

registerReportTarget(
  "pair_name",
  loader(async (db, reporterId, id, clubId) => {
    const row = (
      await db.query(
        `SELECT p.id, p.name, p.player_low, p.player_high FROM arena_pairs p
         WHERE p.id = $2 AND p.tenant_id = $3 AND p.name IS NOT NULL AND btrim(p.name) <> ''
           AND $1 NOT IN (p.player_low, p.player_high) AND ${MEMBER("$1", "$3")}`,
        [reporterId, id, clubId],
      )
    ).rows[0];
    return row ? { targetId: Number(row.id), authorId: null, clubId, content: { name: String(row.name) }, people: [Number(row.player_low), Number(row.player_high)] } : null;
  }),
);

registerReportTarget(
  "avatar",
  loader(async (db, reporterId, id, clubId) => {
    const row = (
      await db.query(
        `SELECT p.id, p.avatar_url FROM players p
         WHERE p.id = $2 AND p.id <> $1 AND p.deleted_at IS NULL AND p.avatar_url IS NOT NULL AND p.leaderboard_visible
           AND EXISTS (SELECT 1 FROM club_members tm WHERE tm.tenant_id = $3 AND tm.user_id = p.id) AND ${MEMBER("$1", "$3")}`,
        [reporterId, id, clubId],
      )
    ).rows[0];
    return row ? { targetId: Number(row.id), authorId: Number(row.id), clubId, content: { avatarUrl: String(row.avatar_url) }, platformOnly: true } : null;
  }),
);

registerReportTarget(
  "gallery_photo",
  loader(async (db, reporterId, id, clubId) => {
    const row = (
      await db.query(
        `SELECT ph.id, ph.player_id, ph.caption, ph.display_url FROM player_photos ph JOIN players o ON o.id = ph.player_id AND o.deleted_at IS NULL
         WHERE ph.id = $2 AND ph.tenant_id = $3 AND ph.purpose = 'gallery' AND ph.status = 'approved' AND ph.deleted_at IS NULL
           AND ${MEMBER("$1", "$3")}`,
        [reporterId, id, clubId],
      )
    ).rows[0];
    return row
      ? { targetId: Number(row.id), authorId: Number(row.player_id), clubId, content: { caption: (row.caption as string | null) ?? null, displayUrl: String(row.display_url) } }
      : null;
  }),
);

// ── Blocks in one club ──────────────────────────────────────────────────────

export type ClubBlock = { blockerId: number; blockedId: unknown; clubId: number };
/** `name` is null for someone the blocker no longer sees in the club (hidden from the board, or gone, with nothing in the Arena). */
export type BlockedPlayer = { playerId: number; name: string | null; blockedAt: string };

/**
 * Player `p` has a game still to come among the club's open games (what they wrote there is shown to every member),
 * so they can be blocked from its page. For blocking only: the list of blocks still names by SEEN, so someone off the
 * leaderboard is never named by it.
 */
const POSTING = (p: string, club: string) =>
  `EXISTS (SELECT 1 FROM open_matches om WHERE om.tenant_id = ${club} AND om.created_by = ${p}.id AND om.cancelled_at IS NULL AND om.starts_at > now() AND ${p}.deleted_at IS NULL)`;

/**
 * Blocks someone in this club whom the blocker already sees there (SEEN), or
 * who has an open game there (POSTING), never yourself. Again is the same
 * answer. `not_found` for anyone else (a hidden or former member with nothing
 * in the Arena, another club's, a deleted account, an id nobody has), and for
 * a blocker who isn't an active member here: blocking can't be used to find
 * who exists.
 */
export async function blockInClub(db: Db, { clubId, blockerId, blockedId }: ClubBlock): Promise<Result<null, "not_found">> {
  if (!isId(clubId) || !isId(blockerId) || !isId(blockedId) || blockerId === blockedId) return err("not_found");
  const { rows } = await db.query(
    `WITH who AS (
       SELECT b.id FROM players b
       WHERE b.id = $3 AND (${SEEN("b", "$1", "$2")} OR ${POSTING("b", "$1")}) AND ${MEMBER("$2", "$1")}
     ), added AS (
       INSERT INTO player_blocks (tenant_id, blocker_id, blocked_id) SELECT $1, $2, who.id FROM who
       ON CONFLICT (tenant_id, blocker_id, blocked_id) DO NOTHING
     )
     SELECT count(*)::int AS n FROM who`,
    [clubId, blockerId, blockedId],
  );
  return Number(rows[0]?.n) > 0 ? ok(null) : err("not_found");
}

/** Lifts the blocker's own block in this club. The same answer whether or not there was one. */
export async function unblockInClub(db: Db, { clubId, blockerId, blockedId }: ClubBlock): Promise<Result<null, never>> {
  if (isId(clubId) && isId(blockerId) && isId(blockedId)) {
    await db.query(`DELETE FROM player_blocks WHERE tenant_id = $1 AND blocker_id = $2 AND blocked_id = $3`, [clubId, blockerId, blockedId]);
  }
  return ok(null);
}

/**
 * The players this person blocked in this club, newest first, so each can
 * be lifted. Named as the board names them while the blocker still sees
 * them (SEEN); otherwise no name (the card would hide it too). Deleted
 * accounts aren't listed.
 */
export async function listClubBlocks(db: Db, { clubId, playerId }: { clubId: number; playerId: number }): Promise<BlockedPlayer[]> {
  if (!isId(clubId) || !isId(playerId)) return [];
  let rows: Record<string, unknown>[];
  try {
    ({ rows } = await db.query(
      `SELECT p.id, CASE WHEN ${SEEN("p", "$1", "$2")} THEN ${DISPLAY_NAME_SQL} END AS name, b.created_at
       FROM player_blocks b JOIN players p ON p.id = b.blocked_id AND p.deleted_at IS NULL
       WHERE b.tenant_id = $1 AND b.blocker_id = $2
       ORDER BY b.created_at DESC, p.id DESC LIMIT 500`,
      [clubId, playerId],
    ));
  } catch (e) {
    // Migration 0029 isn't applied to this database yet: no club blocks.
    if (!isMissingTable(e)) throw e;
    return [];
  }
  return rows.map((r) => ({ playerId: Number(r.id), name: r.name === null ? null : String(r.name), blockedAt: new Date(r.created_at as string | Date).toISOString() }));
}

/**
 * Who is hidden from one viewer in one club, and why:
 * - `all`: everyone whose notes, pair name and photo they don't see;
 * - `here`: the people they blocked in this club (they can lift those here);
 * - `socialMine`: the people they blocked in Social (lifted only in Social).
 * The rest of `all` blocked the viewer in Social: a Social block works both
 * ways, and only its blocker can lift it.
 */
export type Hidden = { all: ReadonlySet<number>; here: ReadonlySet<number>; socialMine: ReadonlySet<number> };

export async function hiddenFrom(db: Db, { clubId, viewerId }: { clubId: number | null; viewerId: number }): Promise<Hidden> {
  if (!isId(viewerId)) return { all: new Set(), here: new Set(), socialMine: new Set() };
  const social = `SELECT blocked_id AS id, 'social_mine' AS why FROM user_blocks WHERE blocker_id = $1
     UNION ALL SELECT blocker_id, 'social_theirs' FROM user_blocks WHERE blocked_id = $1`;
  let rows: Record<string, unknown>[];
  try {
    ({ rows } = await db.query(
      `SELECT blocked_id AS id, 'here' AS why FROM player_blocks WHERE tenant_id = $1 AND blocker_id = $2
       UNION ALL SELECT blocked_id, 'social_mine' FROM user_blocks WHERE blocker_id = $2
       UNION ALL SELECT blocker_id, 'social_theirs' FROM user_blocks WHERE blocked_id = $2`,
      [isId(clubId) ? clubId : null, viewerId],
    ));
  } catch (e) {
    // Migration 0029 isn't applied to this database yet: nobody has blocked anyone in a club, and Social's blocks still hide.
    if (!isMissingTable(e)) throw e;
    ({ rows } = await db.query(social, [viewerId]));
  }
  const of = (why: string) => new Set(rows.filter((r) => r.why === why).map((r) => Number(r.id)));
  return { all: new Set(rows.map((r) => Number(r.id))), here: of("here"), socialMine: of("social_mine") };
}

// ── Hiding on the way out ───────────────────────────────────────────────────

type Node = Record<string, unknown>;
const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);
const playerIds = (pair: unknown): number[] =>
  isNode(pair) && Array.isArray(pair.players) ? pair.players.map((p) => (isNode(p) ? Number(p.id) : NaN)).filter((n) => Number.isFinite(n)) : [];
/** An Arena pair as the API sends it (arena.ts pairViewSchema): a name and its two players. */
const isPair = (v: Node) => "name" in v && Array.isArray(v.players) && "avgRank" in v;
/** A challenge as the API sends it: a note, and the pair that posted it (one of whom wrote the note). */
const isChallenge = (v: Node) => "note" in v && isNode(v.posting);

/**
 * The Arena as this viewer sees it: every pair with a hidden player in it
 * loses its name, and every challenge such a pair posted loses its note.
 * Wherever they are in the snapshot (open, live, mine, the crown, the feed,
 * after a game), so a new place can't be missed. Returns a copy.
 */
export function hideInArena<T>(state: T, hidden: ReadonlySet<number>): T {
  if (hidden.size === 0) return state;
  const touches = (pair: unknown) => playerIds(pair).some((id) => hidden.has(id));
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isNode(v)) return v;
    const out: Node = {};
    for (const [k, x] of Object.entries(v)) out[k] = walk(x);
    if (isPair(v) && touches(v)) out.name = null;
    if (isChallenge(v) && touches(v.posting)) out.note = null;
    return out;
  };
  return walk(state) as T;
}

/** Leaderboard rows: a hidden player's photo is left out. Returns new rows. */
export function hideOnBoard<R extends { playerId: number; avatarUrl: string | null }>(rows: readonly R[], hidden: ReadonlySet<number>): R[] {
  return rows.map((r) => (hidden.has(r.playerId) ? { ...r, avatarUrl: null } : r));
}

/**
 * A player's card: their photo left out when hidden; `blocked` when this
 * viewer blocked them in the club (the card offers Unblock), and
 * `blockedInSocial` when the viewer blocked them in Social only (the card
 * says to lift it there).
 */
export function hideOnCard<C extends { id: number; avatarUrl: string | null }>(card: C, hidden: Hidden): C & { blocked: boolean; blockedInSocial: boolean } {
  const blocked = hidden.here.has(card.id);
  return { ...card, avatarUrl: hidden.all.has(card.id) ? null : card.avatarUrl, blocked, blockedInSocial: !blocked && hidden.socialMine.has(card.id) };
}
