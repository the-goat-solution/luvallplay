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
  inDeclineCooldown,
  isOpenChallenge,
  lapseOutcome,
  normalisePair,
  pendingOverdue,
  playBy,
  reachProblem,
  reachablePositions,
  respondBy,
  settlement,
  swapPlaces,
  winningPair,
} from "@luvallplay/core/ladder";
import { ladder, lt } from "@luvallplay/i18n/ladder";

const DAY = 86_400_000;
const T0 = new Date("2026-12-01T00:00:00Z");

test("the numbers the owner confirms: 3 places, 7 days to answer, 14 to play, 10 points, a forfeit win once in 30 days", () => {
  assert.deepEqual(
    { reach: LADDER_RULES.maxReach, respond: LADDER_RULES.respondDays, play: LADDER_RULES.playDays, bonus: LADDER_RULES.winBonus, forfeit: LADDER_RULES.forfeitCooldownDays, decline: LADDER_RULES.declineCooldownDays },
    { reach: 3, respond: 7, play: 14, bonus: 10, forfeit: 30, decline: 7 },
  );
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
