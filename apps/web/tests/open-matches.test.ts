// Open matches (build sheet item 1.6, module `polls`): the pure rules in
// packages/core/src/open-matches.ts and the notices (lib/open-matches/notify.ts)
// against a small fake database. The same code against a real Postgres, with
// two people tapping the last slot at once, is tests/open-matches-api.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTICE_TYPES } from "@luvallplay/core/notices";
import { OPEN_MATCH_LIMITS, checkNewOpenMatch, freeSlots, openMatchState } from "@luvallplay/core/open-matches";
import { DEFAULT_WORD_LISTS } from "@luvallplay/core/social";
import { openMatchNotices, tellAboutOpenMatches, PUBLISH_FAN_OUT, type OpenMatchEvent } from "../lib/open-matches/notify.ts";
import type { Db } from "../lib/polls/store.ts";

const NOW = new Date("2030-01-07T09:00:00.000Z");
const day = (n: number, hour = 7) => new Date(Date.UTC(2030, 0, n, hour)).toISOString();

test("limits are what the database's checks and the screens share", () => {
  assert.deepEqual({ ...OPEN_MATCH_LIMITS }, { minSlots: 2, maxSlots: 8, place: 80, note: 200, perPlayer: 3, daysAhead: 60 });
});

test("a new game: a future time, 2 to 8 players, optional words trimmed; the first thing wrong is named", () => {
  const ok = checkNewOpenMatch({ startsAt: day(10), slots: 4, place: "  Court 3  ", note: " Doubles,\n friendly ", level: "intermediate", discipline: "doubles" }, NOW);
  assert.deepEqual(ok, { ok: true, value: { startsAt: day(10), slots: 4, place: "Court 3", note: "Doubles, friendly", level: "intermediate", discipline: "doubles" } });
  const bare = checkNewOpenMatch({ startsAt: day(10), slots: 2, place: "  ", note: null }, NOW);
  assert.deepEqual(bare, { ok: true, value: { startsAt: day(10), slots: 2, place: null, note: null, level: null, discipline: null } });

  const code = (i: Parameters<typeof checkNewOpenMatch>[0]) => {
    const r = checkNewOpenMatch(i, NOW);
    return r.ok ? "ok" : r.code;
  };
  assert.equal(code({ startsAt: "soon", slots: 4 }), "starts_invalid");
  assert.equal(code({ startsAt: "", slots: 4 }), "starts_invalid");
  assert.equal(code({ startsAt: day(6), slots: 4 }), "starts_in_past");
  assert.equal(code({ startsAt: NOW.toISOString(), slots: 4 }), "starts_in_past");
  assert.equal(code({ startsAt: new Date(NOW.getTime() + 61 * 86_400_000).toISOString(), slots: 4 }), "starts_too_far");
  for (const slots of [1, 9, 2.5, Number.NaN]) assert.equal(code({ startsAt: day(10), slots }), "slots_invalid", String(slots));
  assert.equal(code({ startsAt: day(10), slots: 4, place: "x".repeat(81) }), "place_too_long");
  assert.equal(code({ startsAt: day(10), slots: 4, note: "x".repeat(201) }), "note_too_long");
  assert.equal(code({ startsAt: day(10), slots: 4, level: "pro" }), "level_invalid");
  assert.equal(code({ startsAt: day(10), slots: 4, discipline: "triples" }), "discipline_invalid");
});

test("a place or note the word filter doesn't pass is refused: every member of the club reads them", () => {
  const code = (words: { place?: string; note?: string }) => {
    const r = checkNewOpenMatch({ startsAt: day(10), slots: 4, ...words }, NOW);
    return r.ok ? "ok" : r.code;
  };
  // The filter's own entries, so none is written out here. A held word is refused too: nobody reviews a game.
  for (const word of [DEFAULT_WORD_LISTS.reject[0], DEFAULT_WORD_LISTS.hold[0]]) {
    assert.equal(code({ note: `friendly ${word} game` }), "not_allowed");
    assert.equal(code({ place: `${word} court` }), "not_allowed");
  }
  assert.equal(code({ place: "Court 3", note: "Bring a spare racket" }), "ok");
});

test("a game is cancelled, begun, full or open; free slots never go below zero", () => {
  const m = { cancelledAt: null, startsAt: day(10), filled: 2, slots: 4 };
  assert.equal(openMatchState(m, NOW), "open");
  assert.equal(openMatchState({ ...m, filled: 4 }, NOW), "full");
  assert.equal(openMatchState({ ...m, startsAt: day(7, 8) }, NOW), "started");
  assert.equal(openMatchState({ ...m, startsAt: day(7, 9) }, NOW), "started", "at its time it has begun");
  assert.equal(openMatchState({ ...m, filled: 4, cancelledAt: day(8) }, NOW), "cancelled");
  assert.equal(freeSlots({ filled: 1, slots: 4 }), 3);
  assert.equal(freeSlots({ filled: 5, slots: 4 }), 0);
});

test("the six notice types are 'roster' notices the banner knows", () => {
  for (const t of ["openMatch", "openMatchJoined", "openMatchFull", "openMatchLeft", "openMatchCancelled", "openMatchSlot"] as const) assert.equal(NOTICE_TYPES[t].kind, "roster", t);
});

// ── Notices, against a fake database ──────────────────────────────────────

const opts = { clubName: () => "Three Wolves" };
const HEAD = { starts_at: "2030-01-10T07:00:00.000Z", slots: 4, filled: 2, place: "Court 3", level: "intermediate", cancelled_at: null, created_by: 2 };

/** Answers by the shape of the query: the match's head, the actor's name, the people a query would return. */
function fakeDb(o: { head?: Record<string, unknown> | null; people?: number[]; actor?: string | null; claim?: boolean } = {}): Db & { queries: { text: string; params?: unknown[] }[] } {
  const queries: { text: string; params?: unknown[] }[] = [];
  return {
    queries,
    query: async (text, params) => {
      queries.push({ text, params });
      if (text.includes("SET slot_freed_notified_at")) return { rows: o.claim === false ? [] : [{ id: 7 }] };
      if (text.includes("FROM open_matches WHERE")) return { rows: o.head === null ? [] : [o.head ?? HEAD] };
      if (text.includes("AS name FROM players")) return { rows: o.actor === null ? [] : [{ name: o.actor ?? "Adam G." }] };
      return { rows: (o.people ?? [3, 4]).map((user_id) => ({ user_id })) };
    },
  };
}
const E = { clubId: 1, clubSlug: "three-wolves", matchId: 7, actorId: 2 } as const;

test("published: every member but the poster; push stays on (a game needs a player); the notice opens the game, not a join", async () => {
  const db = fakeDb();
  const notices = await openMatchNotices(db, { type: "published", ...E }, opts);
  assert.deepEqual(notices.map((n) => n.to), [3, 4]);
  assert.deepEqual(notices[0].input, {
    kind: "roster",
    clubName: "Three Wolves",
    actor: "Adam G.",
    path: "/c/three-wolves/open-matches/7",
    group: "open-match:7",
    type: "openMatch",
    title: "Adam G. needs 2 more players",
    body: "Thu 10 Jan, 8:00 pm, Court 3. Level: intermediate. Tap to join.",
    preview: "Thu 10 Jan, 8:00 pm, Court 3",
  });
  assert.equal(notices[0].input.push, undefined);
  // Receivers: active, live, not blocked either way, not suspended, never the poster; capped.
  const sql = db.queries.find((q) => q.text.includes("FROM club_members cm"))!;
  for (const part of ["cm.status = 'active'", "cm.user_id <> $2", "deleted_at IS NULL", "user_blocks", "player_suspensions", `LIMIT ${PUBLISH_FAN_OUT}`]) assert.ok(sql.text.includes(part), part);
  assert.deepEqual(sql.params, [1, 2]);
});

test("published: nothing for a game that is gone, full or begun", async () => {
  assert.deepEqual(await openMatchNotices(fakeDb({ head: null }), { type: "published", ...E }, opts), []);
  assert.deepEqual(await openMatchNotices(fakeDb({ head: { ...HEAD, cancelled_at: "2030-01-08T00:00:00Z" } }), { type: "published", ...E }, opts), []);
  assert.deepEqual(await openMatchNotices(fakeDb({ head: { ...HEAD, filled: 4 } }), { type: "published", ...E }, opts), []);
  assert.deepEqual(await openMatchNotices(fakeDb({ head: { ...HEAD, starts_at: "2020-01-01T00:00:00Z" } }), { type: "published", ...E }, opts), []);
});

test("joined: the poster only (Inbox); full: everyone in it (Inbox); left: those still in; cancelled: those who joined, pushed", async () => {
  const joined = await openMatchNotices(fakeDb({ people: [2] }), { type: "joined", ...E, actorId: 3, nowFull: false }, opts);
  assert.deepEqual(joined.map((n) => n.to), [2]);
  assert.equal(joined[0].input.type, "openMatchJoined");
  assert.equal(joined[0].input.push, false);
  assert.match(joined[0].input.title, /joined your match/);
  assert.match(joined[0].input.body, /2 slots left/);

  const dbFull = fakeDb({ people: [2, 4], head: { ...HEAD, filled: 4 } });
  const full = await openMatchNotices(dbFull, { type: "joined", ...E, actorId: 3, nowFull: true }, opts);
  assert.deepEqual(full.map((n) => n.to), [2, 4]);
  assert.equal(full[0].input.type, "openMatchFull");
  assert.equal(full[0].input.push, false);
  const poster = dbFull.queries.find((q) => q.text.includes("FROM open_match_players"))!;
  assert.ok(!poster.text.includes("mp.player_id = m.created_by"), "the whole game is told when it fills");

  const onlyPoster = fakeDb({ people: [2] });
  await openMatchNotices(onlyPoster, { type: "joined", ...E, actorId: 3, nowFull: false }, opts);
  assert.ok(onlyPoster.queries.find((q) => q.text.includes("FROM open_match_players"))!.text.includes("mp.player_id = m.created_by"));

  const left = await openMatchNotices(fakeDb({ people: [2, 4] }), { type: "left", ...E, actorId: 3 }, opts);
  assert.equal(left[0].input.type, "openMatchLeft");
  assert.equal(left[0].input.push, false);
  assert.match(left[0].input.body, /2 slots are open again/);

  const cancelled = await openMatchNotices(fakeDb({ people: [3, 4] }), { type: "cancelled", ...E, actorId: 2 }, opts);
  assert.deepEqual(cancelled.map((n) => n.to), [3, 4]);
  assert.equal(cancelled[0].input.type, "openMatchCancelled");
  assert.equal(cancelled[0].input.push, undefined, "they would turn up otherwise: pushed");
  assert.equal(cancelled[0].input.path, "/c/three-wolves/open-matches/7");
  assert.match(cancelled[0].input.body, /Thu 10 Jan, 8:00 pm, Court 3 is off/);
});

test("telling never throws, skips a module that is off, and one failed notice doesn't stop the rest", async () => {
  const sent: number[] = [];
  const notify = async (id: number) => {
    if (id === 3) throw new Error("push down");
    sent.push(id);
  };
  const ev: OpenMatchEvent = { type: "published", ...E };
  assert.equal(await tellAboutOpenMatches(fakeDb({ people: [3, 4, 5] }), ev, { ...opts, notify }), 2);
  assert.deepEqual(sent, [4, 5]);
  assert.equal(await tellAboutOpenMatches(fakeDb(), ev, { ...opts, notify, moduleOn: async () => false }), 0);
  const broken: Db = {
    query: async () => {
      throw new Error("db down");
    },
  };
  assert.equal(await tellAboutOpenMatches(broken, ev, opts), 0);
});

test("slot freed: the members not in a full game, pushed, once; never the one who left, the blocked or those already in", async () => {
  const db = fakeDb({ people: [3, 4, 5], head: { ...HEAD, filled: 3 } });
  const notices = await openMatchNotices(db, { type: "slotOpen", ...E, actorId: 6 }, opts);
  assert.deepEqual(notices.map((n) => n.to), [3, 4, 5]);
  const n = notices[0].input;
  assert.equal(n.type, "openMatchSlot");
  assert.equal(n.kind, "roster");
  assert.equal(n.push, undefined, "a slot needs someone to take it: pushed");
  assert.equal(n.actor, undefined, "the person who left is not named");
  assert.equal(n.path, "/c/three-wolves/open-matches/7");
  assert.equal(n.group, "open-match:7");
  assert.match(n.body, /Thu 10 Jan, 8:00 pm, Court 3\. 1 slot is free\. Tap to join\./);
  // The claim is one UPDATE that only wins when no notice went out in the last 30 minutes.
  const claim = db.queries.find((q) => q.text.includes("SET slot_freed_notified_at"))!;
  for (const part of ["slot_freed_notified_at IS NULL", "interval '30 minutes'", "filled < slots", "cancelled_at IS NULL"]) assert.ok(claim.text.includes(part), part);
  // Receivers: the club's rule, plus not in the game and not blocked either way with its poster; capped.
  const sql = db.queries.find((q) => q.text.includes("FROM club_members cm"))!;
  for (const part of ["cm.status = 'active'", "cm.user_id <> $2", "user_blocks", "player_suspensions", "FROM open_match_players mp", `LIMIT ${PUBLISH_FAN_OUT}`]) assert.ok(sql.text.includes(part), part);
  assert.deepEqual(sql.params, [1, 6, 2, 7], "the leaver is the actor, the poster is checked for blocks");
});

test("slot freed: nobody when the claim is lost (a retry, or a join-and-leave loop), or the game is gone, still full or begun", async () => {
  assert.deepEqual(await openMatchNotices(fakeDb({ claim: false, head: { ...HEAD, filled: 3 } }), { type: "slotOpen", ...E, actorId: 6 }, opts), []);
  assert.deepEqual(await openMatchNotices(fakeDb({ head: null }), { type: "slotOpen", ...E, actorId: 6 }, opts), []);
  const stillFull = fakeDb({ head: { ...HEAD, filled: 4 } });
  assert.deepEqual(await openMatchNotices(stillFull, { type: "slotOpen", ...E, actorId: 6 }, opts), []);
  assert.ok(!stillFull.queries.some((q) => q.text.includes("SET slot_freed_notified_at")), "no claim burnt on a full game");
  assert.deepEqual(await openMatchNotices(fakeDb({ head: { ...HEAD, cancelled_at: "2030-01-08T00:00:00Z", filled: 3 } }), { type: "slotOpen", ...E, actorId: 6 }, opts), []);
  assert.deepEqual(await openMatchNotices(fakeDb({ head: { ...HEAD, starts_at: "2020-01-01T00:00:00Z", filled: 3 } }), { type: "slotOpen", ...E, actorId: 6 }, opts), []);
});
