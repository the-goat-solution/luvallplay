// The lineup and waiting list (build sheet item 1.4, module `polls`): the
// pure rules in packages/core/src/polls/lineup.ts. An admin builds courts
// from a closed poll's answers for one time; yes before maybe, first come
// first served; the rest wait in order, and the next one in takes a spot
// that frees. The API and the screens only ask these.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LINEUP_LIMITS,
  buildLineup,
  capacityOf,
  checkLineupSetup,
  courtsOf,
  freeSpot,
  joinLate,
  lineupOrder,
  lineupProblems,
  openSpots,
  waitingList,
  type Lineup,
  type LineupVote,
} from "@luvallplay/core/polls";

/** A vote at minute `m` past 9 am on 7 Dec. */
const at = (m: number) => new Date(Date.UTC(2026, 11, 7, 9, m)).toISOString();
const v = (playerId: number, answer: LineupVote["answer"], m: number): LineupVote => ({ playerId, answer, votedAt: at(m) });
const ids = (entries: { playerId: number }[]) => entries.map((e) => e.playerId);
const ok = <T>(r: { ok: true; value: T } | { ok: false; code: string }): T => {
  assert.ok(r.ok, JSON.stringify(r));
  return r.value;
};
const sound = (l: Lineup) => assert.deepEqual(lineupProblems(l), []);

test("the setup: 1 to 20 courts, 1 to 8 a court, whole numbers only", () => {
  assert.deepEqual(LINEUP_LIMITS, { courts: 20, perCourt: 8 });
  assert.deepEqual(checkLineupSetup({ courts: 2, perCourt: 4 }), { ok: true, value: { courts: 2, perCourt: 4 } });
  assert.deepEqual(checkLineupSetup({ courts: 20, perCourt: 1 }), { ok: true, value: { courts: 20, perCourt: 1 } });
  for (const courts of [0, 21, 1.5, "2", null, Number.NaN]) assert.deepEqual(checkLineupSetup({ courts, perCourt: 4 }), { ok: false, code: "courts_invalid" }, String(courts));
  for (const perCourt of [0, 9, 2.5, "4", undefined]) assert.deepEqual(checkLineupSetup({ courts: 2, perCourt }), { ok: false, code: "per_court_invalid" }, String(perCourt));
  assert.equal(capacityOf({ courts: 3, perCourt: 4 }), 12);
});

test("the order: yes before maybe, then first come, then the lower id; no is left out", () => {
  const order = lineupOrder([v(5, "maybe", 1), v(3, "yes", 9), v(4, "no", 0), v(2, "yes", 9), v(1, "yes", 30), v(6, "maybe", 0)]);
  assert.deepEqual(ids(order), [2, 3, 1, 6, 5]);
  // The same account twice counts once, at its better place.
  assert.deepEqual(ids(lineupOrder([v(1, "maybe", 0), v(1, "yes", 5), v(2, "yes", 1)])), [2, 1]);
  // An unreadable time goes last in its group, never first.
  assert.deepEqual(ids(lineupOrder([{ playerId: 9, answer: "yes", votedAt: "not a time" }, v(8, "yes", 50)])), [8, 9]);
  assert.deepEqual(lineupOrder([]), []);
});

test("an over-subscribed poll: two courts of four play, the rest wait in order", () => {
  // 11 people can come for 8 places: 9 yes (one of them late), 2 maybe, plus 2 no.
  const votes = [
    v(10, "yes", 0), v(11, "yes", 1), v(12, "yes", 2), v(13, "yes", 3), v(14, "no", 4), v(15, "yes", 5),
    v(16, "maybe", 6), v(17, "yes", 7), v(18, "yes", 8), v(19, "yes", 9), v(20, "no", 10), v(21, "maybe", 11), v(22, "yes", 50),
  ];
  const l = buildLineup(votes, { courts: 2, perCourt: 4 });
  sound(l);
  const courts = courtsOf(l);
  assert.deepEqual(courts.map((c) => [c.court, ids(c.players)]), [[1, [10, 11, 12, 13]], [2, [15, 17, 18, 19]]]);
  const waiting = waitingList(l);
  assert.deepEqual(ids(waiting), [22, 16, 21], "the late yes before both maybes; maybes by time");
  assert.deepEqual(waiting.map((e) => e.waitPosition), [1, 2, 3]);
  assert.deepEqual(waiting.map((e) => e.source), ["yes", "maybe", "maybe"]);
  assert.equal(openSpots(l), 0);
  assert.equal(l.entries.some((e) => e.playerId === 14 || e.playerId === 20), false, "who said no isn't on it");
});

test("an under-subscribed poll: everyone plays, the last court part full, nobody waits", () => {
  const l = buildLineup([v(1, "yes", 0), v(2, "maybe", 1), v(3, "yes", 2), v(4, "yes", 3), v(5, "yes", 4)], { courts: 2, perCourt: 4 });
  sound(l);
  assert.deepEqual(courtsOf(l).map((c) => ids(c.players)), [[1, 3, 4, 5], [2]]);
  assert.deepEqual(waitingList(l), []);
  assert.equal(openSpots(l), 3);
  assert.deepEqual(buildLineup([], { courts: 1, perCourt: 2 }).entries, []);
});

test("the same answers always give the same lineup, whatever order they come in", () => {
  const votes = [v(1, "yes", 3), v(2, "yes", 3), v(3, "maybe", 0), v(4, "yes", 1), v(5, "yes", 2)];
  const a = buildLineup(votes, { courts: 1, perCourt: 2 });
  const b = buildLineup([...votes].reverse(), { courts: 1, perCourt: 2 });
  assert.deepEqual(a, b);
  assert.deepEqual(ids(courtsOf(a)[0].players), [4, 5]);
  assert.deepEqual(ids(waitingList(a)), [1, 2, 3]);
});

test("a spot frees: the first waiting takes it on the same court, and the list moves up", () => {
  const l = buildLineup([v(1, "yes", 0), v(2, "yes", 1), v(3, "yes", 2), v(4, "yes", 3), v(5, "yes", 4), v(6, "maybe", 5), v(7, "maybe", 6)], { courts: 2, perCourt: 2 });
  assert.deepEqual(courtsOf(l).map((c) => ids(c.players)), [[1, 2], [3, 4]]);
  assert.deepEqual(ids(waitingList(l)), [5, 6, 7]);

  const first = ok(freeSpot(l, 2));
  sound(first.lineup);
  assert.equal(first.promoted, 5);
  assert.deepEqual(courtsOf(first.lineup).map((c) => ids(c.players)), [[1, 5], [3, 4]], "5 plays on court 1, where 2 was");
  assert.deepEqual(waitingList(first.lineup).map((e) => [e.playerId, e.waitPosition]), [[6, 1], [7, 2]]);
  assert.equal(first.lineup.entries.find((e) => e.playerId === 2)?.status, "withdrawn", "kept on the record");

  // Someone waiting leaves: nobody is promoted, the ones behind move up.
  const second = ok(freeSpot(first.lineup, 6));
  sound(second.lineup);
  assert.equal(second.promoted, null);
  assert.deepEqual(waitingList(second.lineup).map((e) => [e.playerId, e.waitPosition]), [[7, 1]]);

  // Leaving twice, or someone not on it.
  assert.deepEqual(freeSpot(second.lineup, 2), { ok: false, code: "already_out" });
  assert.deepEqual(freeSpot(second.lineup, 99), { ok: false, code: "not_in_lineup" });
});

test("a spot frees with nobody waiting: it stays open", () => {
  const l = buildLineup([v(1, "yes", 0), v(2, "yes", 1)], { courts: 1, perCourt: 2 });
  const r = ok(freeSpot(l, 1));
  sound(r.lineup);
  assert.equal(r.promoted, null);
  assert.equal(openSpots(r.lineup), 1);
});

test("late: to the end of the waiting list when full, onto the roomiest court when not", () => {
  const full = buildLineup([v(1, "yes", 0), v(2, "yes", 1), v(3, "maybe", 2)], { courts: 1, perCourt: 2 });
  const late = ok(joinLate(full, 9, at(90)));
  sound(late.lineup);
  assert.equal(late.placed, "waiting");
  assert.deepEqual(waitingList(late.lineup).map((e) => [e.playerId, e.waitPosition, e.source]), [[3, 1, "maybe"], [9, 2, "late"]]);
  assert.deepEqual(joinLate(late.lineup, 9, at(91)), { ok: false, code: "already_in" });
  assert.deepEqual(joinLate(late.lineup, 1, at(91)), { ok: false, code: "already_in" });

  // Room on court 2 and nobody waiting: straight on, on the court with the most room.
  const roomy = buildLineup([v(1, "yes", 0), v(2, "yes", 1), v(3, "yes", 2)], { courts: 2, perCourt: 2 });
  const on = ok(joinLate(roomy, 9, at(90)));
  sound(on.lineup);
  assert.equal(on.placed, "playing");
  assert.deepEqual(courtsOf(on.lineup).map((c) => ids(c.players)), [[1, 2], [3, 9]]);

  // Leaving and coming back: to the back, as a late joiner.
  const left = ok(freeSpot(late.lineup, 1)).lineup;
  assert.deepEqual(courtsOf(left).map((c) => ids(c.players)), [[2, 3]]);
  const back = ok(joinLate(left, 1, at(95)));
  sound(back.lineup);
  assert.equal(back.placed, "waiting");
  assert.deepEqual(waitingList(back.lineup).map((e) => [e.playerId, e.waitPosition, e.source, e.joinedAt]), [[9, 1, "late", at(90)], [1, 2, "late", at(95)]]);
});

test("a long run of leaving and joining keeps every rule", () => {
  let l = buildLineup(Array.from({ length: 30 }, (_, i) => v(i + 1, i % 3 === 0 ? "maybe" : "yes", 30 - i)), { courts: 3, perCourt: 4 });
  sound(l);
  assert.equal(waitingList(l).length, 18);
  for (let step = 0; step < 60; step++) {
    const live = l.entries.filter((e) => e.status !== "withdrawn");
    if (step % 3 === 2) l = ok(joinLate(l, 100 + step, at(100 + step))).lineup;
    else if (live.length) {
      const before = waitingList(l)[0]?.playerId ?? null;
      const who = live[(step * 7) % live.length];
      const r = ok(freeSpot(l, who.playerId));
      if (who.status === "playing") assert.equal(r.promoted, before, `step ${step}: the first waiting is promoted`);
      l = r.lineup;
    }
    sound(l);
  }
});

test("lineupProblems finds a broken lineup", () => {
  const bad: Lineup = {
    setup: { courts: 1, perCourt: 1 },
    entries: [
      { playerId: 1, status: "playing", court: 1, waitPosition: null, source: "yes", joinedAt: at(0) },
      { playerId: 2, status: "playing", court: 1, waitPosition: null, source: "yes", joinedAt: at(1) },
      { playerId: 3, status: "waiting", court: null, waitPosition: 2, source: "yes", joinedAt: at(2) },
      { playerId: 4, status: "playing", court: 2, waitPosition: null, source: "yes", joinedAt: at(3) },
    ],
  };
  const problems = lineupProblems(bad);
  assert.ok(problems.includes("court 1 over-full"), problems.join("; "));
  assert.ok(problems.includes("player 4: no court 2"), problems.join("; "));
  assert.ok(problems.some((p) => p.startsWith("waiting list not numbered")), problems.join("; "));
});
