// The Arena's "Just happened" filter: All or Mine, kept on the device.
import { test } from "node:test";
import assert from "node:assert/strict";
import { feedFor, readFeedView, saveFeedView, wonBy, type FeedItem } from "../src/screens/arena/feed.ts";
import { memoryStorage } from "../src/lib/storage.ts";

const chip = (id: number) => ({ id, name: `P${id}`, initials: "P", rank: 0, seat: null, tarnishing: false });
const pair = (a: number, b: number) => ({ id: a * 100 + b, name: null, players: [chip(a), chip(b)] as [ReturnType<typeof chip>, ReturnType<typeof chip>], avgRank: 0 });
const result = (id: number, w: [number, number], l: [number, number]) =>
  ({ kind: "result", id, at: "2026-12-01T10:00:00Z", winners: pair(...w), losers: pair(...l), scoreW: 21, scoreL: 12, retired: false, stickers: [], hasStats: false }) as FeedItem;
const rankup = (player: number) => ({ kind: "rankup", at: "2026-12-01T10:00:00Z", player: chip(player), rank: 2 }) as FeedItem;

test("the choice is kept as it was left; no choice, or anything unknown, is All", () => {
  const storage = memoryStorage();
  assert.equal(readFeedView(storage), "all");
  saveFeedView(storage, "mine");
  assert.equal(readFeedView(storage), "mine");
  saveFeedView(storage, "all");
  assert.equal(readFeedView(storage), "all");
  storage.set("arena.feed", "yours");
  assert.equal(readFeedView(storage), "all");
});

test("All is the board's feed; Mine is the board's own list of your games", () => {
  const feed = [result(1, [1, 2], [3, 4]), result(2, [5, 6], [7, 8])];
  const myFeed = [result(1, [1, 2], [3, 4]), rankup(1), result(0, [1, 9], [3, 4])];
  assert.equal(feedFor({ feed, myFeed }, "all", 1), feed);
  assert.equal(feedFor({ feed, myFeed }, "mine", 1), myFeed);
});

test("an older board without your own list: your games and your rank-ups out of the shared feed", () => {
  const feed = [result(1, [1, 2], [3, 4]), result(2, [5, 6], [7, 8]), rankup(1), rankup(5), result(3, [5, 6], [1, 9])];
  assert.deepEqual(feedFor({ feed }, "mine", 1).map((f) => (f.kind === "result" ? f.id : `up${f.player.id}`)), [1, "up1", 3]);
  assert.deepEqual(feedFor({ feed }, "mine", null), []);
});

test("won, lost, or not in it", () => {
  const game = result(1, [1, 2], [3, 4]);
  assert.equal(wonBy(game, 2), true);
  assert.equal(wonBy(game, 3), false);
  assert.equal(wonBy(game, 9), null);
  assert.equal(wonBy(game, null), null);
  assert.equal(wonBy(rankup(1), 1), null);
});
