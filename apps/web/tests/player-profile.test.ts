// A player's playing profile (build sheet item 1.1): the pure rules in
// packages/core/src/player-profile.ts, and the level that seeds a rating.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_RATING, newRating } from "@luvallplay/core/rating";
import {
  LEVEL_START_RATING,
  PROFILE_DISCIPLINES,
  PROFILE_LEVELS,
  PROFILE_SIDES,
  PROFILE_STYLES,
  checkPlayingProfile,
  hasAnyAnswer,
  profileSportFor,
  sideForOldApps,
  startingRating,
} from "@luvallplay/core/player-profile";

test("every level has a start, rising with the level, and the middle one is today's 1500", () => {
  assert.deepEqual(PROFILE_LEVELS.map(startingRating), [1200, 1350, 1500, 1700, 1900]);
  for (let i = 1; i < PROFILE_LEVELS.length; i++) assert.ok(startingRating(PROFILE_LEVELS[i]) > startingRating(PROFILE_LEVELS[i - 1]));
  assert.equal(LEVEL_START_RATING.intermediate, DEFAULT_RATING);
  assert.equal(newRating().rating, DEFAULT_RATING);
});

test("no level, or one we don't know, starts where everyone starts today", () => {
  for (const v of [null, undefined, "", "pro", "BEGINNER", 3, {}, []]) assert.equal(startingRating(v), DEFAULT_RATING, String(v));
});

test("the four word lists are the ones the database checks (migration 0045)", () => {
  assert.deepEqual([...PROFILE_LEVELS], ["beginner", "improver", "intermediate", "advanced", "competitive"]);
  assert.deepEqual([...PROFILE_SIDES], ["left", "right", "front", "back", "either"]);
  assert.deepEqual([...PROFILE_STYLES], ["attacking", "defensive", "all_round", "net_player"]);
  assert.deepEqual([...PROFILE_DISCIPLINES], ["singles", "doubles", "mixed"]);
});

test("a full profile, a partial one and an empty one are all fine: skipping never blocks", () => {
  assert.deepEqual(checkPlayingProfile({ sport: "badminton", level: "advanced", side: "left", style: "attacking", discipline: "mixed" }), {
    ok: true,
    value: { sport: "badminton", level: "advanced", side: "left", style: "attacking", discipline: "mixed" },
  });
  assert.deepEqual(checkPlayingProfile({ sport: "badminton", level: "beginner" }), {
    ok: true,
    value: { sport: "badminton", level: "beginner", side: null, style: null, discipline: null },
  });
  const empty = checkPlayingProfile({ sport: "pickleball", level: null, side: null, style: null, discipline: null });
  assert.ok(empty.ok && !hasAnyAnswer(empty.value));
});

test("an unknown word is refused and names the field", () => {
  const base = { sport: "badminton" };
  assert.deepEqual(checkPlayingProfile({ ...base, level: "pro" }), { ok: false, field: "level" });
  assert.deepEqual(checkPlayingProfile({ ...base, side: "middle" }), { ok: false, field: "side" });
  assert.deepEqual(checkPlayingProfile({ ...base, style: "Attacking" }), { ok: false, field: "style" });
  assert.deepEqual(checkPlayingProfile({ ...base, discipline: "triples" }), { ok: false, field: "discipline" });
  assert.deepEqual(checkPlayingProfile({ ...base, level: 2 }), { ok: false, field: "level" });
  assert.deepEqual(checkPlayingProfile({ ...base, level: ["beginner"] }), { ok: false, field: "level" });
});

test("a sport must be one with a scoring pack; a body that is not an object is refused", () => {
  assert.deepEqual(checkPlayingProfile({ level: "beginner" }), { ok: false, field: "sport" });
  assert.deepEqual(checkPlayingProfile({ sport: "chess" }), { ok: false, field: "sport" });
  assert.deepEqual(checkPlayingProfile({ sport: "__proto__" }), { ok: false, field: "sport" });
  for (const v of [null, undefined, "x", 4, []]) assert.deepEqual(checkPlayingProfile(v), { ok: false, field: "sport" });
});

test("the sport an onboarding is for: the club's first known one, else badminton", () => {
  assert.equal(profileSportFor(["pickleball", "badminton"]), "pickleball");
  assert.equal(profileSportFor(["bowls", "tennis"]), "tennis");
  assert.equal(profileSportFor(["bowls"]), "badminton");
  assert.equal(profileSportFor([]), "badminton");
  assert.equal(profileSportFor(null), "badminton");
});

test("Front and Back read as either for apps released before them; the others are unchanged", () => {
  assert.equal(sideForOldApps("front"), "either");
  assert.equal(sideForOldApps("back"), "either");
  assert.equal(sideForOldApps("either"), "either");
  assert.equal(sideForOldApps("left"), "left");
  assert.equal(sideForOldApps(null), null);
  assert.equal(checkPlayingProfile({ sport: "badminton", level: null, side: "front", style: null, discipline: null }).ok, true);
  assert.equal(checkPlayingProfile({ sport: "badminton", level: null, side: "back", style: null, discipline: null }).ok, true);
});
