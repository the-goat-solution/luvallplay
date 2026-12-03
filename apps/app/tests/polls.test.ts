// Availability polls in the app (screens/polls): the club's own clock for
// the form's times, and the screens' entry and routes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { instantDay, zonedInstant } from "../src/lib/format.ts";
import { backTarget, isFocusPath, titleKeyForPath } from "../src/lib/nav.ts";
import { pageFor } from "../src/lib/skeleton-pages.ts";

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

test("the polls pages: reached from Home, each with Back, a title and a skeleton", () => {
  for (const p of ["/polls", "/polls/new", "/polls/12"]) assert.equal(isFocusPath(p), true, p);
  assert.deepEqual(backTarget("/polls"), { to: "/home", parent: "nav_home" });
  assert.deepEqual(backTarget("/polls/new"), { to: "/polls", parent: "polls_title" });
  assert.deepEqual(backTarget("/polls/12"), { to: "/polls", parent: "polls_title" });
  assert.equal(titleKeyForPath("/polls"), "polls_title");
  assert.equal(titleKeyForPath("/polls/12"), "polls_title");
  assert.equal(pageFor("/polls")?.screen, "polls");
  assert.equal(pageFor("/polls/12")?.screen, "poll");
  assert.equal(pageFor("/polls/new")?.screen, "poll-new");
});
