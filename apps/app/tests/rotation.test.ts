// Rotating-partner nights in the app (build sheet item 2.3, screens/rotation):
// both languages complete, which nights the card shows and which one it opens
// first, and which sentence "my next match" is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rotation } from "@luvallplay/i18n/rotation";
import { FINISHED_SHOWN_DAYS, chosenNight, daysSince, mineState, moveKey, shownNights, signed } from "../src/screens/rotation/logic.ts";
import type { RotationSummary } from "../src/screens/rotation/data.ts";

test("both languages say everything, nothing is empty, no emoji, placeholders match, and the Vietnamese is its own", () => {
  assert.deepEqual(Object.keys(rotation.vi).sort(), Object.keys(rotation.en).sort());
  for (const lang of ["en", "vi"] as const) {
    for (const [k, v] of Object.entries(rotation[lang])) {
      assert.ok(v.trim(), `${lang}.${k} is empty`);
      assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, `${lang}.${k}`);
    }
  }
  for (const k of ["title", "mine_title", "board_title", "board_empty", "empty_title", "a_plan", "err_total_mismatch", "done_finished"] as const) assert.notEqual(rotation.vi[k], rotation.en[k], `vi.${k} is translated`);
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const k of Object.keys(rotation.en) as (keyof typeof rotation.en)[]) assert.deepEqual(vars(rotation.vi[k]), vars(rotation.en[k]), k);
});

test("the words are sport-neutral: no sport is named on a shared surface", () => {
  const sports = /\b(pickleball|badminton|tennis|padel|squash|volleyball|shuttle|racket|racquet)\b/i;
  for (const lang of ["en", "vi"] as const) for (const [k, v] of Object.entries(rotation[lang])) assert.doesNotMatch(v, sports, `${lang}.${k}`);
});

const night = (id: number, status: "live" | "finished", playedOn: string): RotationSummary => ({
  id, format: "americano", kind: "americano", title: `Night ${id}`, playedOn, status, courts: 2, pointsPerMatch: 24, roundsPlanned: 7, roundsStarted: 3, players: 8, mine: true,
});
const NOW = new Date(2026, 11, 10, 20, 0, 0); // 10 December 2026, evening, the person's own calendar

test("days since a night, in the person's calendar and never negative", () => {
  assert.equal(daysSince("2026-12-10", NOW), 0);
  assert.equal(daysSince("2026-12-09", NOW), 1);
  assert.equal(daysSince("2026-12-03", NOW), 7);
  assert.equal(daysSince("2026-12-25", NOW), 0, "a date ahead is today, not minus fifteen");
});

test("the card shows live nights first, then finished ones from the last week, and nothing older", () => {
  const events = [night(5, "finished", "2026-12-09"), night(4, "live", "2026-12-10"), night(3, "finished", "2026-12-03"), night(2, "finished", "2026-12-02"), night(1, "live", "2026-12-08")];
  assert.deepEqual(shownNights(events, NOW).map((e) => e.id), [4, 1, 5, 3]);
  assert.equal(FINISHED_SHOWN_DAYS, 7);
  assert.deepEqual(shownNights([night(2, "finished", "2026-11-01")], NOW), [], "an old night is not offered: the card says there is nothing to follow");
  assert.deepEqual(shownNights([], NOW), []);
});

test("the night opened is the one the person chose if it is still shown, else the first", () => {
  const shown = [night(4, "live", "2026-12-10"), night(5, "finished", "2026-12-09")];
  assert.equal(chosenNight(shown, null)?.id, 4);
  assert.equal(chosenNight(shown, 5)?.id, 5);
  assert.equal(chosenNight(shown, 99)?.id, 4, "a night that went away falls back to the first");
  assert.equal(chosenNight([], 5), null);
});

const person = (name: string | null, you = false) => ({ name, you });
test("which sentence 'my next match' is", () => {
  const live = { status: "live" as const };
  assert.equal(mineState({ ...live, me: null }), "not_playing");
  assert.equal(mineState({ status: "finished", me: { rank: 1, next: null, sittingOut: false } }), "finished");
  assert.equal(mineState({ ...live, me: { rank: null, next: { round: 2, court: 1, partner: person("Mia"), opponents: [person("Pete"), person(null)], move: null }, sittingOut: false } }), "next");
  assert.equal(mineState({ ...live, me: { rank: 2, next: null, sittingOut: true } }), "sitting_out");
  assert.equal(mineState({ ...live, me: { rank: 2, next: null, sittingOut: false } }), "waiting");
});

test("King of the Court: how a player got to their court, in words (nothing in round 1 or after a bye)", () => {
  assert.equal(moveKey({ move: "up", court: 2 }), "mine_move_up");
  assert.equal(moveKey({ move: "down", court: 3 }), "mine_move_down");
  assert.equal(moveKey({ move: "stay", court: 1 }), "mine_move_stay_top", "the winners of the top court stay on the King court");
  assert.equal(moveKey({ move: "stay", court: 4 }), "mine_move_stay_bottom", "the losers of the bottom court stay");
  assert.equal(moveKey({ move: null, court: 1 }), null);
  for (const k of ["format_king_note", "mine_court_king", "mine_move_up", "mine_move_down", "mine_move_stay_top", "mine_move_stay_bottom", "col_court", "board_note_king", "court_king", "a_format_king_of_court", "a_king_help", "a_plan_lead_king", "a_start_confirm_king", "err_result_locked"] as const) {
    assert.ok(rotation.en[k] && rotation.vi[k], k);
  }
  assert.match(rotation.en.a_king_help, /Doubles only/);
});

test("a point difference carries its sign", () => {
  assert.equal(signed(4), "+4");
  assert.equal(signed(0), "0");
  assert.equal(signed(-3), "-3");
});
