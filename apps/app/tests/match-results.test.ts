// Score entry in the app (build sheet item 1.5, screens/open-matches/result-logic):
// the live per-game marks agree with the rules the server asks again, club
// variants change them, and both languages have every sentence the server's
// refusals and the game problems need.
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchResults } from "@luvallplay/i18n/match-results";
import { ruleSetFor, type RuleSet } from "@luvallplay/core/match-results";
import { RESULT_ERRORS, canAddGame, liveCheck, matchProblemKey, problemKey, resultErrorKey, type Row } from "../src/screens/open-matches/result-logic.ts";

const std = ruleSetFor("badminton") as RuleSet;
const rows = (...g: [string, string][]): Row[] => g;
const bad = (set: RuleSet, g: [string, string]) => {
  const r = liveCheck(set, rows(g)).rows[0];
  return r.state === "bad" ? r.problem : r.state;
};

test("both languages say everything, nothing is empty, no emoji, same placeholders", () => {
  assert.deepEqual(Object.keys(matchResults.vi).sort(), Object.keys(matchResults.en).sort());
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const lang of ["en", "vi"] as const) {
    for (const [k, v] of Object.entries(matchResults[lang])) {
      assert.ok(v.trim(), `${lang}.${k}`);
      assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, `${lang}.${k}`);
    }
  }
  for (const k of Object.keys(matchResults.en) as (keyof typeof matchResults.en)[]) assert.deepEqual(vars(matchResults.vi[k]), vars(matchResults.en[k]), k);
  for (const k of ["save", "confirm", "dispute", "err_bad_score"] as const) assert.notEqual(matchResults.vi[k], matchResults.en[k]);
});

test("every refusal the server makes, and every game problem, has a sentence", () => {
  for (const [code, key] of Object.entries(RESULT_ERRORS)) assert.ok(matchResults.en[key], code);
  assert.equal(resultErrorKey({ code: "unheard_of" }), "err_failed");
  assert.equal(resultErrorKey(null), "err_failed");
  for (const p of ["not_whole", "negative", "tie", "unfinished", "need_two_clear", "ended_earlier", "over_cap", "too_big"] as const) assert.ok(matchResults.en[problemKey(p)], p);
  for (const p of ["bad_format", "no_games", "too_few_games", "too_many_games"] as const) assert.ok(matchResults.en[matchProblemKey(p)], p);
});

test("impossible games are marked as typed, with the reason", () => {
  assert.equal(bad(std, ["21", "20"]), "need_two_clear");
  assert.equal(bad(std, ["22", "21"]), "need_two_clear");
  assert.equal(bad(std, ["25", "20"]), "ended_earlier");
  assert.equal(bad(std, ["31", "29"]), "over_cap");
  assert.equal(bad(std, ["21", "21"]), "tie");
  assert.equal(bad(std, ["10", "5"]), "unfinished");
  assert.equal(bad(std, ["-1", "21"]), "not_whole");
  assert.equal(bad(std, ["21", ""]), "empty");
  for (const ok of [["21", "19"], ["22", "20"], ["30", "29"], ["21", "0"], ["24", "22"]] as [string, string][]) assert.equal(bad(std, ok), "ok", ok.join("-"));
});

test("a match sends only when every game passes and the match is decided", () => {
  assert.equal(liveCheck(std, rows(["21", "10"])).send, null, "best of 3 isn't decided by one game");
  assert.equal(liveCheck(std, rows(["21", "10"])).match?.problem, "too_few_games");
  const won = liveCheck(std, rows(["21", "10"], ["21", "15"]));
  assert.deepEqual(won.send, [[21, 10], [21, 15]]);
  assert.deepEqual(won.won, { you: 2, them: 0 });
  assert.equal(liveCheck(std, rows(["21", "10"], ["21", "15"], ["21", "5"])).send, null, "played on after the match was won");
  assert.equal(liveCheck(std, rows(["21", "10"], ["10", "21"], ["21", "19"])).won?.you, 2);
  assert.equal(liveCheck(std, rows(["21", "10"], ["21", "20"])).send, null, "a bad game blocks the send");
  assert.equal(liveCheck(std, []).match?.problem, "no_games");
});

test("club variants: games to 15, best of 1 and 5", () => {
  const to15 = { ...std, target: 15, cap: 21 };
  assert.equal(bad(to15, ["15", "13"]), "ok");
  assert.equal(bad(to15, ["18", "15"]), "ended_earlier");
  assert.equal(bad(to15, ["21", "20"]), "ok");
  assert.equal(bad(to15, ["22", "20"]), "over_cap");
  const one = { ...std, bestOf: 1 };
  assert.deepEqual(liveCheck(one, rows(["21", "5"])).send, [[21, 5]]);
  assert.ok(!canAddGame(one, rows(["21", "5"])));
  const five = { ...std, bestOf: 5 };
  assert.ok(canAddGame(five, rows(["21", "5"], ["21", "5"])));
  assert.ok(!canAddGame(five, rows(["1", "1"], ["1", "1"], ["1", "1"], ["1", "1"], ["1", "1"])));
  // No cap: the game goes on until two clear.
  const noCap = { ...std, cap: null };
  assert.equal(bad(noCap, ["31", "29"]), "ok");
});
