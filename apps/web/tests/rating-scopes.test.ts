// The scopes of a skill-rating board (build sheet N1): who is on a City, Country or World board, and which scopes are
// worth offering. Pure rules (packages/core/src/rating/scopes.ts); the database's side is tests/rating-global.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MIN_BOARD_ENTRIES, WIDE_BOARD_MAX_RANKED, inScope, isBoardScope, wideBoard, wideScopes, type WideRow } from "@luvallplay/core/rating";

const today = "2026-12-07";
const row = (handle: string, o: Partial<WideRow> = {}): WideRow => ({
  handle,
  name: handle,
  rating: 1500,
  rd: 60,
  games: 20,
  lastPlayed: "2026-12-01",
  city: "Auckland",
  country: "NZ",
  isViewer: false,
  ...o,
});
const AKL = { city: "Auckland", country: "NZ" };
const handles = (b: { ranked: { handle: string }[]; provisional: { handle: string }[] }) => [b.ranked.map((e) => e.handle), b.provisional.map((e) => e.handle)];

test("a place is the club's city and country; a scope without its place has nobody", () => {
  assert.equal(inScope(row("a"), "city", AKL), true);
  assert.equal(inScope(row("a", { city: "Wellington" }), "city", AKL), false);
  // accents, case and spacing don't matter ("Hà Nội" = "ha noi"), but the country does: two cities of one name stay apart
  assert.equal(inScope(row("a", { city: " auckland " }), "city", AKL), true);
  assert.equal(inScope(row("a", { city: "Auckland", country: "AU" }), "city", AKL), false);
  assert.equal(inScope(row("a", { city: "Wellington" }), "country", AKL), true);
  assert.equal(inScope(row("a", { country: "AU" }), "country", AKL), false);
  assert.equal(inScope(row("a", { country: "AU" }), "world", AKL), true);
  // a club with no city listed has no City board; no country, no Country board
  assert.equal(inScope(row("a"), "city", { city: null, country: "NZ" }), false);
  assert.equal(inScope(row("a", { city: null }), "city", AKL), false);
  assert.equal(inScope(row("a"), "country", { city: null, country: null }), false);
});

test("a person in two clubs is on a City board when ANY of their clubs is in the city, and counts once", () => {
  const rows = [row("two", { city: "Wellington" }), row("two", { city: "Auckland" }), row("solo", { city: "Wellington" })];
  assert.deepEqual(handles(wideBoard(rows, "city", AKL, { today })), [["two"], []]);
  assert.deepEqual(handles(wideBoard(rows, "country", AKL, { today })), [["solo", "two"].sort(), []].map((x) => x));
  const world = wideBoard(rows, "world", AKL, { today });
  assert.equal(world.ranked.length, 2);
});

test("ranked by shown rating, ties share a rank; provisional players are listed apart, unranked; stale ratings are off", () => {
  const rows = [
    row("a", { rating: 1620 }),
    row("b", { rating: 1580.4 }),
    row("c", { rating: 1580.2 }),
    row("new", { rating: 1700, games: 2, rd: 200 }),
    row("idle", { rating: 1800, lastPlayed: "2026-03-01" }),
  ];
  const b = wideBoard(rows, "world", AKL, { today });
  assert.deepEqual(b.ranked.map((e) => [e.handle, e.rank]), [["a", 1], ["b", 2], ["c", 2]]);
  assert.deepEqual(b.provisional.map((e) => [e.handle, e.rank]), [["new", 0]]);
});

test("an entry carries a handle and a name, nothing that is an account", () => {
  const e = wideBoard([row("h1", { name: "Mia T." })], "world", AKL, { today }).ranked[0];
  assert.deepEqual(Object.keys(e).sort(), ["games", "handle", "name", "rank", "rating", "rd", "you"]);
});

test("the viewer's row is always on the board they are on, even past the cap", () => {
  const rows = Array.from({ length: WIDE_BOARD_MAX_RANKED + 20 }, (_, i) => row(`p${String(i).padStart(4, "0")}`, { rating: 2000 - i }));
  rows.push(row("me", { rating: 900, isViewer: true }));
  const b = wideBoard(rows, "world", AKL, { today });
  assert.equal(b.ranked.length, WIDE_BOARD_MAX_RANKED + 1);
  const me = b.ranked.at(-1)!;
  assert.deepEqual([me.handle, me.you, me.rank], ["me", true, WIDE_BOARD_MAX_RANKED + 21]);
  assert.equal(b.ranked.filter((e) => e.you).length, 1);
});

test("only scopes with data are offered: enough people, and a wider scope only when it adds someone", () => {
  assert.equal(MIN_BOARD_ENTRIES, 2);
  // one person alone is not a board
  assert.deepEqual(wideScopes([row("only")], AKL, { today }), []);
  // two in the city: City is offered; Country and World are the same two, so they add nothing
  assert.deepEqual(wideScopes([row("a"), row("b")], AKL, { today }), [{ scope: "city", count: 2 }]);
  // a third in the country (another city) makes Country a board of its own; a fourth abroad, World
  const rows = [row("a"), row("b"), row("c", { city: "Wellington" }), row("d", { country: "AU", city: "Sydney" })];
  assert.deepEqual(wideScopes(rows, AKL, { today }), [
    { scope: "city", count: 2 },
    { scope: "country", count: 3 },
    { scope: "world", count: 4 },
  ]);
  // a club with no city listed: no City board, Country and World as they are
  assert.deepEqual(wideScopes(rows, { city: null, country: "NZ" }, { today }).map((s) => s.scope), ["country", "world"]);
  // people who are not on any board (idle) don't count
  assert.deepEqual(wideScopes([row("a"), row("b", { lastPlayed: "2025-01-01" })], AKL, { today }), []);
});

test("the scope names", () => {
  for (const s of ["club", "city", "country", "world"]) assert.equal(isBoardScope(s), true);
  for (const s of ["", "global", "CITY", null, 3]) assert.equal(isBoardScope(s), false);
});
