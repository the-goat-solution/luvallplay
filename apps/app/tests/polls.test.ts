// Availability polls in the app (screens/polls): the club's own clock for
// the form's times, and the screens' entry and routes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { instantDay, zonedInstant } from "../src/lib/format.ts";
import { backTarget, isFocusPath, titleKeyForPath } from "../src/lib/nav.ts";
import { pageFor } from "../src/lib/skeleton-pages.ts";
import { lineup } from "@luvallplay/i18n/lineup";
import { DEFAULT_PER_COURT, LINEUP_ERRORS, defaultCourts, lineupErrorKey } from "../src/screens/polls/lineup-logic.ts";

test("a date and a time in the club's time zone, whatever the device's", () => {
  // Auckland is UTC+13 in December (daylight time), UTC+12 in June.
  assert.equal(zonedInstant("2026-12-12", "19:00", "Pacific/Auckland"), "2026-12-12T06:00:00.000Z");
  assert.equal(zonedInstant("2026-06-12", "19:00", "Pacific/Auckland"), "2026-06-12T07:00:00.000Z");
  assert.equal(zonedInstant("2026-12-12", "19:00", "Asia/Ho_Chi_Minh"), "2026-12-12T12:00:00.000Z");
  assert.equal(zonedInstant("2026-12-12", "19:00", "UTC"), "2026-12-12T19:00:00.000Z");
  assert.equal(zonedInstant("", "19:00", "UTC"), null);
  assert.equal(zonedInstant("2026-12-12", "", "UTC"), null);
  assert.match(instantDay("2026-12-12T06:00:00.000Z", "en-NZ", "Pacific/Auckland"), /^Sat,? 12 Dec$/);
  assert.match(instantDay("2026-12-12T06:00:00.000Z", "en-NZ", "America/Los_Angeles"), /^Fri,? 11 Dec$/);
});

test("the polls pages: reached from My profile's Club pages, each with Back, a title and a skeleton", () => {
  for (const p of ["/polls", "/polls/new", "/polls/12"]) assert.equal(isFocusPath(p), true, p);
  assert.deepEqual(backTarget("/polls"), { to: "/profile", parent: "nav_profile" });
  // The shop is reached the same way, so Back names where it was opened from.
  assert.deepEqual(backTarget("/shop"), { to: "/profile", parent: "nav_profile" });
  assert.deepEqual(backTarget("/polls/new"), { to: "/polls", parent: "polls_title" });
  assert.deepEqual(backTarget("/polls/12"), { to: "/polls", parent: "polls_title" });
  assert.equal(titleKeyForPath("/polls"), "polls_title");
  assert.equal(titleKeyForPath("/polls/12"), "polls_title");
  assert.equal(pageFor("/polls")?.screen, "polls");
  assert.equal(pageFor("/polls/12")?.screen, "poll");
  assert.equal(pageFor("/polls/new")?.screen, "poll-new");
});

test("the lineup section (item 1.4): every refusal has a sentence, both languages say everything, no emoji", () => {
  assert.deepEqual(Object.keys(lineup.vi).sort(), Object.keys(lineup.en).sort());
  for (const lang of ["en", "vi"] as const) {
    for (const [k, v] of Object.entries(lineup[lang])) {
      assert.ok(v.trim(), `${lang}.${k} is empty`);
      assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, `${lang}.${k}`);
    }
  }
  for (const k of ["title", "waiting_title", "publish", "leave", "join_waiting"] as const) assert.notEqual(lineup.vi[k], lineup.en[k], `vi.${k} is translated`);
  // Every code the server answers with (apps/web/lib/polls/lineup-store.ts) has its own sentence.
  const codes = ["poll_open", "courts_invalid", "per_court_invalid", "unknown_option", "published", "not_published", "started", "already_in", "already_out", "not_in_lineup", "no_lineup", "conflict", "forbidden", "not_member"];
  for (const code of codes) {
    assert.ok(LINEUP_ERRORS[code], code);
    assert.ok(lineup.en[lineupErrorKey({ code })], code);
  }
  assert.equal(lineupErrorKey({ code: "unheard_of" }), "err_failed");
  assert.equal(lineupErrorKey(null), "err_failed");
  // The build form starts from the time's places: 16 places, 4 a court, is 4 courts.
  assert.equal(DEFAULT_PER_COURT, 4);
  assert.equal(defaultCourts(16, 4), 4);
  assert.equal(defaultCourts(3, 4), 1);
  assert.equal(defaultCourts(500, 4), 20);
  assert.equal(defaultCourts(null, 4), 2);
});
