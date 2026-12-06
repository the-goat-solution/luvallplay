// The pairs ladder and challenge matches (build sheet item 2.8): the rules in
// packages/core/src/ladder and the words in packages/i18n/src/ladder.ts.
// Pure: no database. The store, notices and endpoints are in ladder-api.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LADDER_RULES,
  acceptedOverdue,
  cleanPairName,
  closeGap,
  declineOutcome,
  declineWindowStart,
  finalStandings,
  formatSeasonEnd,
  graceEnd,
  inDeclineCooldown,
  inPauseGrace,
  inRematchCooldown,
  isOpenChallenge,
  isPaused,
  lapseOutcome,
  nextSeasonEnd,
  normalisePair,
  parseSeasonEnd,
  pauseBlocksChallenge,
  pauseDaysValid,
  pauseEnd,
  pauseProblem,
  pauseWindowStart,
  pendingOverdue,
  playBy,
  reachProblem,
  reachablePositions,
  reminderDue,
  respondBy,
  settlement,
  swapPlaces,
  winningPair,
} from "@luvallplay/core/ladder";
import { ladder, lt } from "@luvallplay/i18n/ladder";

const DAY = 86_400_000;
const T0 = new Date("2026-12-01T00:00:00Z");

test("the decided numbers (docs/plans/pairs-ladder-rules.md): 3 places, 7 days to answer, 14 to play, 10 points, one climb without playing in 30 days, one free decline in 30 days, 7 days before a rematch", () => {
  assert.deepEqual(
    { reach: LADDER_RULES.maxReach, respond: LADDER_RULES.respondDays, play: LADDER_RULES.playDays, bonus: LADDER_RULES.winBonus, forfeit: LADDER_RULES.forfeitCooldownDays, decline: LADDER_RULES.declineCooldownDays, free: LADDER_RULES.freeDeclines, window: LADDER_RULES.declineWindowDays, rematch: LADDER_RULES.rematchCooldownDays, pairs: LADDER_RULES.maxPairs, name: LADDER_RULES.nameMax },
    { reach: 3, respond: 7, play: 14, bonus: 10, forfeit: 30, decline: 7, free: 1, window: 30, rematch: 7, pairs: 200, name: 40 },
  );
});

test("no instant rematch: two pairs that played wait seven days before challenging each other again", () => {
  assert.equal(inRematchCooldown(null, T0), false);
  assert.equal(inRematchCooldown(T0, new Date(T0.getTime() + 7 * DAY - 1)), true);
  assert.equal(inRematchCooldown(T0, new Date(T0.getTime() + 7 * DAY)), false);
});

test("ducking: the first decline in 30 days is free; a further one gives the challenger the place, unless it already climbed without playing in 30 days or is no longer below", () => {
  const base = { lastFreeClimbAt: null, challengerBelow: true, now: T0 };
  assert.equal(declineOutcome({ ...base, declinesInWindow: 0 }), "free");
  assert.equal(declineOutcome({ ...base, declinesInWindow: 1 }), "gives_place");
  assert.equal(declineOutcome({ ...base, declinesInWindow: 3 }), "gives_place");
  assert.equal(declineOutcome({ ...base, declinesInWindow: 1, challengerBelow: false }), "free", "the ladder moved: nothing to swap");
  assert.equal(declineOutcome({ ...base, declinesInWindow: 1, lastFreeClimbAt: new Date(T0.getTime() - 10 * DAY) }), "free", "no farming places from friends who decline");
  assert.equal(declineOutcome({ ...base, declinesInWindow: 1, lastFreeClimbAt: new Date(T0.getTime() - 30 * DAY) }), "gives_place");
  assert.equal(declineWindowStart(T0).getTime(), T0.getTime() - 30 * DAY);
});

test("a pair is two different people, the lower id first, so the same two are always the same pair", () => {
  assert.deepEqual(normalisePair(9, 4), { ok: true, a: 4, b: 9 });
  assert.deepEqual(normalisePair(4, 9), { ok: true, a: 4, b: 9 });
  assert.deepEqual(normalisePair(4, 4), { ok: false, code: "same_player" });
  assert.deepEqual(normalisePair(0, 4), { ok: false, code: "bad_player" });
  assert.deepEqual(normalisePair(1.5, 4), { ok: false, code: "bad_player" });
});

test("a pair's name is optional, trimmed, and at most 40 characters", () => {
  assert.deepEqual(cleanPairName(undefined), { ok: true, name: null });
  assert.deepEqual(cleanPairName("   "), { ok: true, name: null });
  assert.deepEqual(cleanPairName("  The   Net  Ninjas "), { ok: true, name: "The Net Ninjas" });
  assert.deepEqual(cleanPairName("x".repeat(40)), { ok: true, name: "x".repeat(40) });
  assert.deepEqual(cleanPairName("x".repeat(41)), { ok: false, code: "name_invalid" });
});

test("the reminder is due once, in the last 2 days of a window that was longer than 2 days, and not after the deadline", () => {
  assert.equal(LADDER_RULES.remindDays, 2);
  const start = T0;
  const deadline = respondBy(start); // 7 days
  const at = (d: number) => new Date(deadline.getTime() - d * DAY);
  const due = (now: Date, remindedAt: Date | null = null, from: Date = start) => reminderDue({ deadline, startedAt: from, remindedAt, now });
  assert.equal(due(at(3)), false, "3 days left: too early");
  assert.equal(due(at(2.0001)), false, "just over 2 days left");
  assert.equal(due(at(2)), true, "exactly 2 days left");
  assert.equal(due(at(1.5)), true);
  assert.equal(due(at(0.001)), true, "a moment before the deadline is still a chance to answer");
  assert.equal(due(at(0)), false, "at the deadline it has lapsed: nothing to remind of");
  assert.equal(due(at(-1)), false, "after the deadline");
  assert.equal(due(at(1.5), at(1.6)), false, "already reminded: never twice");
  // A window of 2 days or less in all has nothing to warn about: the deadline was told when it began.
  const short = new Date(deadline.getTime() - 2 * DAY);
  assert.equal(due(at(1), null, short), false, "exactly 2 days in all");
  assert.equal(due(at(1), null, new Date(short.getTime() - 1)), true, "a moment over 2 days in all");
  assert.equal(due(at(1), null, new Date(deadline.getTime() - DAY)), false, "a window of one day");
  // The play window works the same way (14 days from the yes).
  const yes = new Date(T0.getTime() + 3 * DAY);
  const playDeadline = playBy(yes);
  assert.equal(reminderDue({ deadline: playDeadline, startedAt: yes, remindedAt: null, now: new Date(playDeadline.getTime() - 2 * DAY) }), true);
  assert.equal(reminderDue({ deadline: playDeadline, startedAt: yes, remindedAt: null, now: new Date(playDeadline.getTime() - 3 * DAY) }), false);
});

test("a pair may challenge only a pair above, and no more than three places above", () => {
  assert.equal(reachProblem(5, 4), null);
  assert.equal(reachProblem(5, 2), null);
  assert.equal(reachProblem(5, 1), "too_far");
  assert.equal(reachProblem(5, 5), "not_above");
  assert.equal(reachProblem(5, 6), "not_above");
  assert.equal(reachProblem(1, 1), "not_above", "the top pair challenges nobody");
  assert.deepEqual(reachablePositions(5), [4, 3, 2]);
  assert.deepEqual(reachablePositions(2), [1]);
  assert.deepEqual(reachablePositions(1), []);
});

test("the answer window is seven days, the play window fourteen, both closed at their deadline", () => {
  assert.equal(respondBy(T0).getTime() - T0.getTime(), 7 * DAY);
  assert.equal(playBy(T0).getTime() - T0.getTime(), 14 * DAY);
  assert.equal(pendingOverdue(respondBy(T0), new Date(respondBy(T0).getTime() - 1)), false);
  assert.equal(pendingOverdue(respondBy(T0), respondBy(T0)), true);
  assert.equal(acceptedOverdue(playBy(T0), new Date(playBy(T0).getTime() - 1)), false);
  assert.equal(acceptedOverdue(playBy(T0), playBy(T0)), true);
});

test("a decline blocks the same challenge for seven days", () => {
  assert.equal(inDeclineCooldown(null, T0), false);
  assert.equal(inDeclineCooldown(T0, new Date(T0.getTime() + 7 * DAY - 1)), true);
  assert.equal(inDeclineCooldown(T0, new Date(T0.getTime() + 7 * DAY)), false);
});

test("a challenge nobody answered is a forfeit win for the challenger at most once in 30 days; otherwise it lapses with no change", () => {
  assert.equal(lapseOutcome(null, T0), "forfeit");
  assert.equal(lapseOutcome(new Date(T0.getTime() - 29 * DAY), T0), "void");
  assert.equal(lapseOutcome(new Date(T0.getTime() - 30 * DAY), T0), "forfeit");
  assert.equal(lapseOutcome(new Date(T0.getTime() - 400 * DAY), T0), "forfeit");
});

test("a challenger who wins swaps and earns the bonus; a forfeit swaps without it; a defender who wins moves nobody", () => {
  assert.deepEqual(settlement({ challengerWon: true, forfeit: false }), { swap: true, bonus: 10 });
  assert.deepEqual(settlement({ challengerWon: true, forfeit: true }), { swap: true, bonus: 0 });
  assert.deepEqual(settlement({ challengerWon: false, forfeit: false }), { swap: false, bonus: 0 });
});

test("the winning pair is the pair whose two players were on the winning side; anyone else's game is nobody's", () => {
  const sides = { a: [1, 2], b: [3, 4] };
  assert.equal(winningPair("a", sides, [1, 2], [3, 4]), "challenger");
  assert.equal(winningPair("b", sides, [1, 2], [3, 4]), "defender");
  assert.equal(winningPair("a", { a: [2, 1], b: [3, 4] }, [1, 2], [3, 4]), "challenger", "order does not matter");
  assert.equal(winningPair("a", { a: [1, 5], b: [3, 4] }, [1, 2], [3, 4]), null, "a substitute is not the pair");
  assert.equal(winningPair("a", { a: [1], b: [3] }, [1, 2], [3, 4]), null, "singles is not a pair game");
});

test("a swap moves two pairs once and only while the challenger is still below; a pair leaving closes the gap", () => {
  assert.deepEqual(swapPlaces(["a", "b", "c", "d"], "d", "b"), ["a", "d", "c", "b"]);
  assert.deepEqual(swapPlaces(["a", "b", "c", "d"], "b", "d"), ["a", "b", "c", "d"], "the challenger already above: nothing moves");
  assert.deepEqual(swapPlaces(["a", "b"], "x", "a"), ["a", "b"]);
  assert.deepEqual(closeGap(["a", "b", "c", "d"], "b"), ["a", "c", "d"]);
  assert.equal(isOpenChallenge("pending"), true);
  assert.equal(isOpenChallenge("accepted"), true);
  assert.equal(isOpenChallenge("played"), false);
});

test("the words: Vietnamese has every key, placeholders match, nothing is empty, and no word asks for chat", () => {
  assert.deepEqual(Object.keys(ladder.vi).sort(), Object.keys(ladder.en).sort());
  const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  for (const [key, en] of Object.entries(ladder.en)) {
    const vi = (ladder.vi as Record<string, string>)[key];
    assert.ok(vi.trim(), `${key} is empty in Vietnamese`);
    assert.equal(ph(vi), ph(en), `${key} placeholders`);
    assert.ok(!/\bchat\b|\bmessage (them|your)/i.test(en), `${key} mentions chat`);
  }
  assert.equal(lt("vi", "toast_left"), ladder.vi.toast_left);
  assert.equal(lt("en", "toast_challenged", { days: 7 }), "Challenge sent. They have 7 days to answer.");
});

// ── Holiday pause ───────────────────────────────────────────────────────────

test("a pause is 1 to 21 whole days, twice in a rolling 12 months, then 3 days nobody can challenge the pair", () => {
  assert.deepEqual([LADDER_RULES.pauseMaxDays, LADDER_RULES.pausesPerYear, LADDER_RULES.pauseWindowDays, LADDER_RULES.pauseGraceDays], [21, 2, 365, 3]);
  for (const ok of [1, 7, 21]) assert.equal(pauseDaysValid(ok), true, String(ok));
  for (const bad of [0, 22, -1, 1.5, NaN, "7", null, undefined]) assert.equal(pauseDaysValid(bad), false, String(bad));
  assert.equal(pauseEnd(T0, 21).getTime() - T0.getTime(), 21 * DAY);
  assert.equal(graceEnd(T0).getTime() - T0.getTime(), 3 * DAY);
  assert.equal(T0.getTime() - pauseWindowStart(T0).getTime(), 365 * DAY);
});

test("paused until the end instant, and in grace until three days after it", () => {
  const until = pauseEnd(T0, 5);
  assert.equal(isPaused(null, T0), false);
  assert.equal(isPaused(until, new Date(until.getTime() - 1)), true);
  assert.equal(isPaused(until, until), false, "the end instant is already back");
  const grace = graceEnd(until);
  assert.equal(inPauseGrace(null, T0), false);
  assert.equal(inPauseGrace(grace, new Date(grace.getTime() - 1)), true);
  assert.equal(inPauseGrace(grace, grace), false);
});

test("who may start a pause: a bad length, one already going, an accepted challenge and the yearly limit each refuse; pending challenges do not", () => {
  const base = { days: 7, pausedUntil: null, acceptedOpen: false, startedInWindow: 0, now: T0 };
  assert.equal(pauseProblem(base), null);
  assert.equal(pauseProblem({ ...base, startedInWindow: 1 }), null, "the second one of the year is allowed");
  assert.equal(pauseProblem({ ...base, startedInWindow: 2 }), "limit");
  assert.equal(pauseProblem({ ...base, days: 22 }), "bad_days");
  assert.equal(pauseProblem({ ...base, acceptedOpen: true }), "has_accepted");
  assert.equal(pauseProblem({ ...base, pausedUntil: pauseEnd(T0, 3) }), "already_paused");
  assert.equal(pauseProblem({ ...base, pausedUntil: new Date(T0.getTime() - 1) }), null, "an old pause that ran out is not going");
  // Order of the reasons: length, already paused, accepted, limit.
  assert.equal(pauseProblem({ days: 0, pausedUntil: pauseEnd(T0, 3), acceptedOpen: true, startedInWindow: 2, now: T0 }), "bad_days");
});

test("a pause stops a challenge from the pair, to the pair, and for the 3 days after", () => {
  const free = { challengerPausedUntil: null, defenderPausedUntil: null, defenderGraceUntil: null, now: T0 };
  assert.equal(pauseBlocksChallenge(free), null);
  assert.equal(pauseBlocksChallenge({ ...free, challengerPausedUntil: pauseEnd(T0, 2) }), "paused");
  assert.equal(pauseBlocksChallenge({ ...free, defenderPausedUntil: pauseEnd(T0, 2) }), "defender_paused");
  assert.equal(pauseBlocksChallenge({ ...free, defenderGraceUntil: graceEnd(T0) }), "defender_resting");
  // The challenger's own grace days do not stop it from challenging.
  assert.equal(pauseBlocksChallenge({ ...free, challengerPausedUntil: null }), null);
  assert.equal(pauseBlocksChallenge({ ...free, defenderPausedUntil: new Date(T0.getTime() - 1), defenderGraceUntil: new Date(T0.getTime() - 1) }), null);
});

// ── Seasons ─────────────────────────────────────────────────────────────────

test("the suggested season end is 1 December, in the club's own today; the date is a month and day that exists every year", () => {
  assert.deepEqual(LADDER_RULES.seasonEnd, { month: 12, day: 1 });
  assert.equal(nextSeasonEnd("2026-12-06"), "2027-12-01", "after 1 Dec: next year");
  assert.equal(nextSeasonEnd("2026-12-01"), "2026-12-01", "on the day itself");
  assert.equal(nextSeasonEnd("2026-01-15"), "2026-12-01");
  assert.equal(nextSeasonEnd("2026-04-02", { month: 3, day: 31 }), "2027-03-31");
  assert.deepEqual(parseSeasonEnd("12-01"), { month: 12, day: 1 });
  assert.equal(parseSeasonEnd("02-29"), null, "29 Feb does not exist every year");
  assert.equal(parseSeasonEnd("13-01"), null);
  assert.equal(parseSeasonEnd("04-31"), null);
  assert.equal(parseSeasonEnd("1-1"), null);
  assert.equal(parseSeasonEnd(1201), null);
  assert.equal(formatSeasonEnd({ month: 3, day: 7 }), "03-07");
});

test("the final table is the pairs by place with the points they have; a pair off the ladder is not on it", () => {
  const lines = finalStandings([
    { id: 7, position: 3, points: 0 },
    { id: 4, position: 1, points: 20 },
    { id: 9, position: null, points: 5 },
    { id: 2, position: 2, points: 20 },
  ]);
  assert.deepEqual(lines, [{ pairId: 4, position: 1, points: 20 }, { pairId: 2, position: 2, points: 20 }, { pairId: 7, position: 3, points: 0 }]);
});

test("the pause and season words are in English and Vietnamese (a ladder is 'bảng thách đấu', never 'bảng xếp hạng') (Chinese is checked with the app's other Chinese words)", () => {
  const keys = Object.keys(ladder.en).filter((k) => /^(pause|paused|resting|season|a_season|a_paused|a_rules_pause|rules_pause|toast_paused|toast_resumed|toast_season|err_(paused|defender_paused|defender_resting|already_paused|has_accepted|limit|confirm_cancel|season))/.test(k));
  assert.ok(keys.length >= 40, `found ${keys.length} pause and season keys`);
  for (const k of keys) {
    assert.ok((ladder.vi as Record<string, string>)[k], `vi: ${k}`);
    assert.ok(!/bảng xếp hạng/i.test((ladder.vi as Record<string, string>)[k]), `vi ${k} must not say leaderboard`);
  }
  // Every placeholder in the English is in the translations too.
  for (const k of keys) {
    const slots = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    assert.equal(slots((ladder.vi as Record<string, string>)[k]), slots((ladder.en as Record<string, string>)[k]), `vi placeholders: ${k}`);
  }
});
