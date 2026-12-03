// The Arena's feeds (lib/arena-feeds.ts, built into arena.state's `feed` and `myFeed`): the club's recent
// results, and the viewer's own games and rank-ups. Pure, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFeeds, type FeedWorld } from "../lib/arena-feeds.ts";
import { BOARD_FEED_RESULTS, BOARD_MINE_RESULTS } from "../lib/arena-board-rules.ts";
import type { ChallengeRow } from "../lib/arena-db.ts";

const chip = (id: number) => ({ id, name: `P${id}`, initials: "P", rank: 0, seat: null, tarnishing: false });
const pairView = (pairId: number, players: [number, number]) => ({ id: pairId, name: null, players: [chip(players[0]), chip(players[1])] as [ReturnType<typeof chip>, ReturnType<typeof chip>], avgRank: 0 });

// Posting pair 1 (players 1, 2) beat accepting pair 2 (3, 4), unless `win` says otherwise.
const game = (id: number, at: string, posting: [number, number] = [1, 2], accepting: [number, number] = [3, 4]) =>
  ({ id, status: "completed", postingPair: posting[0] * 10 + posting[1], postingPlayers: posting, acceptingPair: accepting[0] * 10 + accepting[1], acceptingPlayers: accepting, scorePosting: 21, scoreAccepting: 15, completedAt: at, retiredBy: null }) as unknown as ChallengeRow;
const result = (challengeId: number, playerId: number, won: boolean, rankBefore = 1, rankAfter = 1) => ({ challengeId, playerId, won, giantKiller: false, rankBefore, rankAfter });
const world = (challenges: ChallengeRow[], results: ReturnType<typeof result>[]) =>
  ({ challenges, results, statsFor: new Set<number>(), crownEvents: new Map() }) as unknown as FeedWorld;
const ids = (items: { kind: string; id?: number }[]) => items.filter((f) => f.kind === "result").map((f) => f.id);

test("myFeed: only the viewer's games (either pair), newest first, ties by id", () => {
  const w = world(
    [game(1, "2026-12-01T10:00:00Z"), game(2, "2026-12-01T11:00:00Z", [5, 6], [7, 8]), game(3, "2026-12-01T12:00:00Z", [3, 4], [1, 9]), game(4, "2026-12-01T12:00:00Z", [1, 2], [7, 8])],
    [result(1, 1, true), result(1, 3, false), result(2, 5, true), result(3, 3, true), result(4, 1, true)],
  );
  const { feed, myFeed } = buildFeeds(w, { id: 1 }, pairView, chip);
  assert.deepEqual(ids(feed), [4, 3, 2, 1]);
  assert.deepEqual(ids(myFeed), [4, 3, 1], "not game 2, which is between others; 4 before 3 on the same minute");
});

test("myFeed: only the viewer's own rank-ups, not their partner's or the club's", () => {
  const w = world([game(1, "2026-12-01T10:00:00Z"), game(2, "2026-12-01T11:00:00Z", [5, 6], [7, 8])], [
    result(1, 1, true, 1, 2),
    result(1, 2, true, 1, 2),
    result(1, 3, false),
    result(2, 5, true, 3, 4),
  ]);
  const { feed, myFeed } = buildFeeds(w, { id: 1 }, pairView, chip);
  assert.deepEqual(myFeed.filter((f) => f.kind === "rankup").map((f) => (f.kind === "rankup" ? f.player.id : 0)), [1]);
  assert.deepEqual(feed.filter((f) => f.kind === "rankup").map((f) => (f.kind === "rankup" ? f.player.id : 0)).sort(), [1, 2, 5], "the club's feed keeps every rank-up");
});

test("myFeed reaches back past the club's window, up to its own length", () => {
  const many = Array.from({ length: BOARD_FEED_RESULTS + 3 }, (_, i) => game(100 + i, `2026-11-${String(10 + i).padStart(2, "0")}T10:00:00Z`, i === 0 ? [1, 2] : [5, 6], i === 0 ? [3, 4] : [7, 8]));
  const results = many.flatMap((c) => [result(c.id, c.postingPlayers[0], true), result(c.id, c.acceptingPlayers![0], false)]);
  const { feed, myFeed } = buildFeeds(world(many, results), { id: 1 }, pairView, chip);
  assert.equal(feed.length, BOARD_FEED_RESULTS);
  assert.ok(!ids(feed).includes(100), "the viewer's one game is the oldest: off the club's feed");
  assert.deepEqual(ids(myFeed), [100], "but on theirs");
  const mine = Array.from({ length: BOARD_MINE_RESULTS + 2 }, (_, i) => game(200 + i, `2026-10-${String(10 + i).padStart(2, "0")}T10:00:00Z`));
  const long = buildFeeds(world(mine, mine.flatMap((c) => [result(c.id, 1, true)])), { id: 1 }, pairView, chip);
  assert.equal(long.myFeed.length, BOARD_MINE_RESULTS);
});

test("signed out: no myFeed", () => {
  const w = world([game(1, "2026-12-01T10:00:00Z")], [result(1, 1, true, 1, 2)]);
  const { feed, myFeed } = buildFeeds(w, null, pairView, chip);
  assert.equal(ids(feed).length, 1);
  assert.deepEqual(myFeed, []);
});

test("a pair's name and a challenge's note go through Social's word filter: cleaned, cut to length, refused on a reject or a hold", async () => {
  const { ArenaError, arenaText } = await import("../lib/arena-db.ts");
  const refused = (fn: () => unknown, code: string) => assert.throws(fn, (e: unknown) => e instanceof ArenaError && e.code === code);
  // As before: spaces squeezed, cut to the length, nothing typed is no text.
  assert.equal(arenaText("  evening\n game? ", 120, "bad_note"), "evening game?");
  assert.equal(arenaText("Sixes", 24, "bad_name"), "Sixes");
  assert.equal(arenaText("   ", 120, "bad_note"), null);
  assert.equal(arenaText("abcdefghij klmnopqrstuvwxyz", 12, "bad_name"), "abcdefghij k");
  assert.equal(arenaText("abcdefghijk lmnop", 12, "bad_name"), "abcdefghijk", "no space left at the cut");
  // The filter: each with the code its screen has words for (err_bad_name, err_bad_note).
  refused(() => arenaText("f4ggot squad", 24, "bad_name"), "bad_name");
  refused(() => arenaText("come on then, faggots", 120, "bad_note"), "bad_note");
  refused(() => arenaText("kill yourself", 120, "bad_note"), "bad_note");
  refused(() => arenaText("you slut", 24, "bad_name"), "bad_name");
  // The Arena screen shows err_<code>: both codes have words in both languages.
  const { arena } = await import("@luvallplay/i18n/arena");
  for (const lang of ["en", "vi"] as const) for (const key of ["err_bad_name", "err_bad_note"] as const) assert.ok(arena[lang][key].length > 10, `${lang} ${key}`);
});

