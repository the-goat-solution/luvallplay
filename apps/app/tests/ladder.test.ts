// The pairs ladder in the app (build sheet item 2.8, screens/ladder): both languages
// complete, how a refusal is said, how a pair and a decided challenge are named.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ladder } from "@luvallplay/i18n/ladder";
import { dayOf, ladderErrorKey, otherSide, pairLabel, pauseDays, pauseView, resultLine, returnDay } from "../src/screens/ladder/logic.ts";
import type { LadderChallenge, LadderMe, LadderPair } from "../src/screens/ladder/data.ts";

const words = (k: keyof typeof ladder.en, v: Record<string, string | number> = {}) => ladder.en[k].replace(/\{(\w+)\}/g, (_, n: string) => String(v[n] ?? `{${n}}`));
const pair = (over: Partial<LadderPair> = {}): LadderPair => ({
  id: 1, name: null, position: 1, status: "active", players: [{ name: "Mia", you: false }, { name: "Pete", you: false }], points: 0, wins: 0, losses: 0, mine: false, canChallenge: false, ...over,
});
const challenge = (over: Partial<LadderChallenge> = {}): LadderChallenge => ({
  id: 7, status: "pending", challenger: pair({ id: 1 }), defender: pair({ id: 2 }), issuedAt: "2026-12-01T00:00:00Z", respondBy: "2026-12-08T00:00:00Z", playBy: null, settledAt: null,
  openMatchId: null, winner: null, forfeit: false, swapped: false, bonus: 0, side: null, canAnswer: false, canCancel: false, ...over,
});

test("both languages say everything, nothing is empty, no emoji, placeholders match, and nobody is asked to chat", () => {
  assert.deepEqual(Object.keys(ladder.vi).sort(), Object.keys(ladder.en).sort());
  const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  for (const lang of ["en", "vi"] as const) {
    for (const [key, text] of Object.entries(ladder[lang])) {
      assert.ok(text.trim(), `${lang} ${key} is empty`);
      assert.ok(!/\p{Extended_Pictographic}/u.test(text), `${lang} ${key} has an emoji`);
    }
  }
  for (const key of Object.keys(ladder.en) as (keyof typeof ladder.en)[]) assert.equal(ph(ladder.vi[key]), ph(ladder.en[key]), key);
  assert.notEqual(ladder.vi.title, ladder.en.title);
  // Glossary: in Vietnamese "bảng xếp hạng" is the leaderboard; the ladder is "bảng thách đấu" (docs/plans/pairs-ladder-rules.md).
  for (const [key, text] of Object.entries(ladder.vi)) assert.ok(!/bảng xếp hạng/i.test(text), `vi ${key} says the leaderboard's word`);
});

test("a refusal is said in its own words; anything unknown is 'that did not work'", () => {
  assert.equal(ladderErrorKey({ code: "busy" }), "err_busy");
  assert.equal(ladderErrorKey({ code: "cooldown" }), "err_cooldown");
  assert.equal(ladderErrorKey({ code: "too_far" }), "err_too_far");
  assert.equal(ladderErrorKey({ code: "something_new" }), "err_failed");
  assert.equal(ladderErrorKey(null), "err_failed");
  assert.equal(ladderErrorKey(new Error("network")), "err_failed");
  for (const code of ["not_member", "forbidden", "suspended", "not_found", "already_paired", "partner_paired", "blocked", "ladder_full", "no_pair", "not_active", "not_above", "defender_busy", "not_pending", "too_late", "players_invalid", "same_player", "bad_player", "name_invalid", "partner_not_member", "paused", "defender_paused", "defender_resting", "already_paused", "has_accepted", "limit", "confirm_cancel"]) {
    assert.ok(ladderErrorKey({ code }) in ladder.en && ladderErrorKey({ code }) !== "err_failed", code);
  }
});

test("a pair is named by its own name, else by its two players; a hidden person is 'a player' and the person looking is '(you)'", () => {
  assert.equal(pairLabel(pair({ name: "Net Ninjas" }), words), "Net Ninjas");
  assert.equal(pairLabel(pair(), words), "Mia & Pete");
  assert.equal(pairLabel(pair({ players: [{ name: null, you: false }, { name: "Pete", you: true }] }), words), "A player & Pete (you)");
});

test("a challenge is seen from the side the person is on: the challenger sees the defender and the rest see the challenger", () => {
  const c = challenge();
  assert.equal(otherSide({ ...c, side: "challenger" }).id, 2);
  assert.equal(otherSide({ ...c, side: "defender" }).id, 1);
  assert.equal(otherSide({ ...c, side: null }).id, 2);
});

test("a decided challenge reads as the winner and the loser: played, a forfeit, a decline, a lapse with nothing moved, an expiry, a cancel", () => {
  const ch = pair({ id: 1 });
  const de = pair({ id: 2 });
  assert.deepEqual(resultLine(challenge({ status: "played", winner: "challenger" })).key, "recent_won");
  assert.equal(resultLine(challenge({ status: "played", winner: "challenger" })).winner.id, ch.id);
  assert.equal(resultLine(challenge({ status: "played", winner: "defender" })).winner.id, de.id);
  assert.equal(resultLine(challenge({ status: "played", winner: "defender" })).loser.id, ch.id);
  assert.equal(resultLine(challenge({ status: "lapsed", forfeit: true, winner: "challenger" })).key, "recent_forfeit");
  assert.equal(resultLine(challenge({ status: "lapsed", forfeit: false })).key, "status_lapsed");
  assert.equal(resultLine(challenge({ status: "declined" })).key, "status_declined");
  // A decline past the defender's free one gave the challenger the place.
  assert.equal(resultLine(challenge({ status: "declined", swapped: true })).key, "status_declined_place");
  assert.equal(resultLine(challenge({ status: "declined", swapped: true })).loser.id, de.id);
  assert.equal(resultLine(challenge({ status: "expired" })).key, "status_expired");
  assert.equal(resultLine(challenge({ status: "cancelled" })).key, "status_cancelled");
});

test("a date that cannot be read is empty, not 'Invalid Date'", () => {
  assert.equal(dayOf("nonsense"), "");
  assert.notEqual(dayOf("2026-12-08T00:00:00Z"), "");
});

const me = (over: Partial<LadderMe> = {}, pairOver: Partial<LadderPair> = {}): LadderMe => ({
  pair: pair({ mine: true, ...pairOver }), proposedByMe: true, pause: { maxDays: 21, left: 2, nextAt: null, pending: 0, blocked: null }, ...over,
});

test("a pause length is a whole number of days from 1 to the server's maximum; the return day is that many days on", () => {
  assert.equal(pauseDays("7", 21), 7);
  assert.equal(pauseDays(" 21 ", 21), 21);
  for (const bad of ["", "0", "22", "-3", "2.5", "abc", "1e1", "1000"]) assert.equal(pauseDays(bad, 21), null, bad);
  assert.equal(returnDay(new Date("2026-12-06T00:00:00Z"), 3), dayOf("2026-12-09T00:00:00Z"));
});

test("the pause section shows the way to pause, the date while paused, or why it cannot be used", () => {
  const now = new Date("2026-12-06T00:00:00Z");
  assert.deepEqual(pauseView(me(), now), { kind: "form", pending: 0 });
  assert.deepEqual(pauseView(me({ pause: { maxDays: 21, left: 2, nextAt: null, pending: 1, blocked: null } }), now), { kind: "form", pending: 1 });
  assert.deepEqual(pauseView(me({ pause: { maxDays: 21, left: 0, nextAt: "2027-06-01T00:00:00Z", pending: 0, blocked: "limit" } }), now), { kind: "limit" });
  assert.deepEqual(pauseView(me({ pause: { maxDays: 21, left: 1, nextAt: null, pending: 0, blocked: "has_accepted" } }), now), { kind: "accepted" });
  assert.deepEqual(pauseView(me({}, { pausedUntil: "2026-12-10T00:00:00Z" }), now), { kind: "paused" });
  assert.deepEqual(pauseView(me({}, { pausedUntil: "2026-12-05T00:00:00Z" }), now), { kind: "form", pending: 0 }, "a pause that has ended is not shown as going");
  assert.deepEqual(pauseView(me({ pause: null }), now), { kind: "none" }, "an older server sends no pause info");
});
