// Open matches in the app (build sheet item 1.6, screens/open-matches): the
// sentence for every refusal the server makes, both languages complete, the
// post form's request on the club's own clock, and the pages' places in the
// navigation (a notice opens /c/<club>/open-matches/<id>, with the new
// navigation off too).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMatches } from "@luvallplay/i18n/open-matches";
import { backTarget, isFocusPath } from "../src/lib/nav.ts";
import { backTargetV2, isFocusPathV2 } from "../src/lib/nav-v2.ts";
import { oldRouteFor, redirectV2 } from "../src/lib/nav-v2-moves.ts";
import { DEFAULT_SLOTS, OPEN_MATCH_ERRORS, blankPost, freeKey, openMatchErrorKey, postBody, reportGameHref } from "../src/screens/open-matches/logic.ts";

test("both languages say everything, nothing is empty, no emoji, and the Vietnamese is its own", () => {
  assert.deepEqual(Object.keys(openMatches.vi).sort(), Object.keys(openMatches.en).sort());
  for (const lang of ["en", "vi"] as const) {
    for (const [k, v] of Object.entries(openMatches[lang])) {
      assert.ok(v.trim(), `${lang}.${k} is empty`);
      assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, `${lang}.${k}`);
    }
  }
  for (const k of ["title", "join", "leave", "cancel_match", "post", "err_full"] as const) assert.notEqual(openMatches.vi[k], openMatches.en[k], `vi.${k} is translated`);
  // Same placeholders in both languages.
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const k of Object.keys(openMatches.en) as (keyof typeof openMatches.en)[]) assert.deepEqual(vars(openMatches.vi[k]), vars(openMatches.en[k]), k);
});

test("every code the server answers with has its own sentence; an unknown one has the general one", () => {
  const codes = [
    "starts_invalid", "starts_in_past", "starts_too_far", "slots_invalid", "place_too_long", "note_too_long", "not_allowed", "level_invalid", "discipline_invalid",
    "too_many", "suspended", "not_member", "forbidden", "not_found", "already_in", "full", "started", "cancelled", "not_in", "poster",
  ];
  for (const code of codes) {
    assert.ok(OPEN_MATCH_ERRORS[code], code);
    assert.ok(openMatches.en[openMatchErrorKey({ code })], code);
  }
  assert.equal(openMatchErrorKey({ code: "unheard_of" }), "err_failed");
  assert.equal(openMatchErrorKey(null), "err_failed");
  // The race the whole feature is about: the last slot taken a moment earlier reads as "full", not as a failure.
  assert.match(openMatches.en.err_full, /last slot/);
});

test("free slots read as one or many", () => {
  assert.deepEqual(freeKey(1), { key: "slots_free_one", n: 1 });
  assert.deepEqual(freeKey(3), { key: "slots_free", n: 3 });
});

test("the post form: the club's clock for the date and time, empty words are null, doubles to start", () => {
  const f = { ...blankPost(), date: "2026-12-12", start: "19:00", place: "  Court 3 ", level: "intermediate", note: "" };
  assert.equal(f.slots, String(DEFAULT_SLOTS));
  const r = postBody(f, "Pacific/Auckland");
  assert.ok("body" in r);
  assert.deepEqual(r.body, { startsAt: "2026-12-12T06:00:00.000Z", slots: 4, place: "Court 3", note: null, level: "intermediate", discipline: null });
  assert.deepEqual(postBody({ ...f, date: "" }, "UTC"), { error: "err_starts_invalid" });
  assert.deepEqual(postBody({ ...f, start: "" }, "UTC"), { error: "err_starts_invalid" });
});

test("a link from a notice opens the game: with the new navigation, and with it off", () => {
  const pick = (m: string | null) => (m === "polls" ? "three-wolves" : null);
  // Legacy addresses (what a person with the new navigation off is on) move into the club's page.
  assert.equal(redirectV2("/open-matches", {}, "", pick), "/c/three-wolves/open-matches");
  assert.equal(redirectV2("/open-matches/7", {}, "", pick), "/c/three-wolves/open-matches/7");
  // The club's own address, opened with the new navigation off, goes to the legacy screen of that club.
  assert.deepEqual(oldRouteFor("/c/three-wolves/open-matches/7"), { href: "/open-matches/7", club: "three-wolves" });
  assert.deepEqual(oldRouteFor("/c/three-wolves/open-matches"), { href: "/open-matches", club: "three-wolves" });
});

test("the pages are pages of their own, with Back to where the card is,", () => {
  for (const p of ["/open-matches", "/open-matches/7"]) {
    assert.equal(isFocusPath(p), true, p);
    assert.deepEqual(backTarget(p), { to: "/polls", parent: "polls_title" }, p);
  }
  for (const p of ["/c/three-wolves/open-matches", "/c/three-wolves/open-matches/7"]) {
    assert.equal(isFocusPathV2(p), true, p);
    assert.deepEqual(backTargetV2(p), { to: "/c/three-wolves/play", parent: "club_play" }, p);
  }
});

test("reporting a game writes to the safety contact, naming the game", () => {
  assert.equal(reportGameHref("Report: open game 7 at three-wolves"), "mailto:safety@luvallplay.com?subject=Report%3A%20open%20game%207%20at%20three-wolves");
});
