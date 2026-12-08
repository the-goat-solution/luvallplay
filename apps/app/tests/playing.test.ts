// How you play (build sheet item 1.1: profile onboarding; screens/playing): the form's rules, what the profile card
// shows from what was saved, the words in both languages, and that none of it is on the first screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { playerProfile } from "@luvallplay/i18n/player-profile";
import { PROFILE_DISCIPLINES, PROFILE_LEVELS, PROFILE_SIDES, PROFILE_STYLES } from "@luvallplay/core/player-profile";
import { NO_ANSWERS, QUESTIONS, answerKey, answersOf, canSave, choose, hasAnswer, legendKey, levelHintKey, saveBody, sportKey, summaryRows } from "../src/screens/playing/logic.ts";

const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

test("the form asks the server's four questions with the server's words, in a quick order", () => {
  assert.deepEqual(QUESTIONS.map((q) => q.field), ["level", "side", "style", "discipline"]);
  assert.deepEqual(QUESTIONS[0].answers, [...PROFILE_LEVELS]);
  assert.deepEqual(QUESTIONS[1].answers, [...PROFILE_SIDES]);
  assert.deepEqual(QUESTIONS[2].answers, [...PROFILE_STYLES]);
  assert.deepEqual(QUESTIONS[3].answers, [...PROFILE_DISCIPLINES]);
});

test("every question, choice, level hint and sport has words in English and Vietnamese", () => {
  for (const lang of ["en", "vi"] as const) {
    const words = playerProfile[lang] as Record<string, string>;
    for (const q of QUESTIONS) {
      assert.ok(words[legendKey(q.field)], `${lang} ${q.field} legend`);
      for (const a of q.answers) assert.ok(words[answerKey(q.field, a)], `${lang} ${q.field} ${a}`);
    }
    for (const level of PROFILE_LEVELS) assert.ok(words[levelHintKey(level)], `${lang} hint ${level}`);
    for (const sport of ["badminton", "table-tennis", "pickleball"]) assert.ok(words[sportKey(sport)], `${lang} ${sport}`);
  }
  assert.deepEqual(Object.keys(playerProfile.vi).sort(), Object.keys(playerProfile.en).sort());
});

test("tapping a choice picks it, tapping it again clears it, and picking another replaces it", () => {
  let a = choose(NO_ANSWERS, "level", "advanced");
  assert.equal(a.level, "advanced");
  a = choose(a, "level", "advanced");
  assert.equal(a.level, null);
  a = choose(choose(a, "side", "left"), "side", "right");
  assert.equal(a.side, "right");
  assert.deepEqual(NO_ANSWERS, { level: null, side: null, style: null, discipline: null }, "the empty form is never changed");
});

test("skipping: onboarding can't save nothing, but Skip is always there and saves nothing; one tap is enough to save", () => {
  assert.equal(canSave("onboarding", NO_ANSWERS, NO_ANSWERS), false);
  assert.equal(canSave("onboarding", choose(NO_ANSWERS, "discipline", "doubles"), NO_ANSWERS), true);
  const welcome = read("screens/Welcome.tsx");
  // Skip and a finished save both leave for where the person was going; neither waits on the other's answer.
  assert.match(welcome, /<PlayingForm mode="onboarding" onDone=\{leave\} onLeave=\{leave\} \/>/);
  assert.match(welcome, /const leave = \(\) => router\.history\.replace\(after\)/);
  const form = read("screens/playing/PlayingForm.tsx");
  assert.match(form, /t\(mode === "onboarding" \? "skip" : "cancel"\)/);
  assert.doesNotMatch(form, /\brequired[=}]|aria-required/, "no answer is required");
});

test("editing needs a change; clearing everything is one", () => {
  const initial = answersOf({ level: "improver", side: "left", style: null, discipline: "mixed" });
  assert.equal(canSave("edit", initial, initial), false);
  assert.equal(canSave("edit", choose(initial, "style", "attacking"), initial), true);
  assert.equal(canSave("edit", NO_ANSWERS, initial), true);
});

test("the save sends every answer, an empty one as null so the server clears it, for the club's sport", () => {
  const body = saveBody("badminton", choose(NO_ANSWERS, "level", "beginner"));
  assert.deepEqual(body, { sport: "badminton", level: "beginner", side: null, style: null, discipline: null });
});

test("what was saved shows on the profile: one row per question, the unanswered ones as not set", () => {
  const saved = { sport: "badminton", level: "advanced", side: null, style: "all_round", discipline: "mixed" } as const;
  const rows = summaryRows(answersOf(saved));
  assert.deepEqual(rows, [
    { field: "level", answer: "advanced" },
    { field: "side", answer: null },
    { field: "style", answer: "all_round" },
    { field: "discipline", answer: "mixed" },
  ]);
  const words = playerProfile.en as Record<string, string>;
  assert.equal(words[answerKey("level", "advanced")], "Advanced");
  assert.equal(words[answerKey("style", "all_round")], "All-round");
  assert.equal(words.not_set, "Not set");
});

test("no profile, or one with no answer, shows the way to add it, not an empty list", () => {
  assert.equal(summaryRows(answersOf(undefined)), null);
  assert.equal(summaryRows(answersOf(null)), null);
  assert.equal(hasAnswer(answersOf({ level: null, side: null, style: null, discipline: null })), false);
  const card = read("screens/playing/PlayingCard.tsx");
  assert.match(card, /t\("add"\)/);
  assert.match(card, /t\("edit_label"\)/, "Edit says what it edits");
});

test("none of it is on the first screen: the profile and Welcome load it lazily, and the shell never names it", () => {
  assert.match(read("screens/Welcome.tsx"), /lazy\(\(\) => import\("\.\/playing\/PlayingForm\.tsx"\)\)/);
  assert.match(read("screens/playing/LazyCard.tsx"), /lazy\(\(\) => import\("\.\/PlayingCard\.tsx"\)\)/);
  for (const file of ["router.tsx", "main.tsx", "Frame.tsx", "hooks.tsx", "screens/Shell.tsx", "screens/Home.tsx"]) {
    assert.doesNotMatch(read(file), /playing|player-profile/, file);
  }
  // The words are their own namespace, not the app's.
  for (const file of ["../../../packages/i18n/src/app-en.ts", "../../../packages/i18n/src/app-vi.ts"]) {
    assert.doesNotMatch(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), /sport_badminton|level_beginner/, file);
  }
});

test("the side question offers Left, Right, Front, Back and Any (stored as either); the answer as given wins over the old-apps word", () => {
  assert.deepEqual(QUESTIONS.find((q) => q.field === "side")!.answers, ["left", "right", "front", "back", "either"]);
  assert.equal(answersOf({ level: null, side: "either", sideChoice: "front", style: null, discipline: null }).side, "front");
  assert.equal(answersOf({ level: null, side: "left", style: null, discipline: null }).side, "left", "a server that sends no sideChoice");
});
