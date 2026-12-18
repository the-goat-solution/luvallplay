// Joining a club from its invite (build sheet item 1.2; screens/Invite.tsx, screens/club/join-logic.ts): today's flow
// (signed in and in the club: straight in) stays as it was, and someone not in the club sees what it offers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clubJoin } from "@luvallplay/i18n/club-join";
import { JOIN_ERRORS, clubSiteUrl, nameFromSlug, inviteCodeFrom, isNotHere, inviteStep, joinErrorKey, noteLength } from "../src/screens/club/join-logic.ts";

test("Signed out: the invite asks them to sign in, as before", () => {
  assert.equal(inviteStep({ signedIn: false, slug: "harbour" }), "signin");
  assert.equal(inviteStep({ signedIn: false, slug: null }), "signin");
});

test("Signed in and in the club: straight in (today's flow)", () => {
  assert.equal(inviteStep({ signedIn: true, slug: "harbour", action: "member" }), "enter");
});

test("Signed in, the answer can't be had (older server, offline) or no club in the link: straight in, as before", () => {
  assert.equal(inviteStep({ signedIn: true, slug: "harbour", failed: true }), "enter");
  assert.equal(inviteStep({ signedIn: true, slug: null }), "enter");
});

test("Signed in, waiting for the answer: a splash, never a flash of the wrong card", () => {
  assert.equal(inviteStep({ signedIn: true, slug: "harbour" }), "loading");
  assert.equal(inviteStep({ signedIn: true, slug: "harbour", action: null }), "loading");
});

test("Not in the club: what it offers (join, ask, the open request, invite only, or not)", () => {
  for (const action of ["join", "request", "pending", "invite_only", "blocked"] as const) {
    assert.equal(inviteStep({ signedIn: true, slug: "harbour", action }), action);
  }
});

test("The invite code comes from the link only when it has the right shape", () => {
  assert.equal(inviteCodeFrom({ invite: "AbC-12_x" }), "AbC-12_x");
  assert.equal(inviteCodeFrom({}), undefined);
  assert.equal(inviteCodeFrom(null), undefined);
  assert.equal(inviteCodeFrom({ invite: "a b" }), undefined);
  assert.equal(inviteCodeFrom({ invite: "x".repeat(65) }), undefined);
  assert.equal(inviteCodeFrom({ invite: { nested: 1 } }), undefined);
});

test("Every refusal has a sentence, and an unknown one gets the general sentence", () => {
  for (const key of Object.values(JOIN_ERRORS)) assert.ok(clubJoin.en[key], key);
  assert.equal(joinErrorKey({ code: "too_soon" }), "err_too_soon");
  assert.equal(joinErrorKey({ code: "something_new" }), "err_failed");
  assert.equal(joinErrorKey(new Error("offline")), "err_failed");
  assert.equal(joinErrorKey(null), "err_failed");
});

test("The note counts characters as the server does, trimmed", () => {
  assert.equal(noteLength("  hi  "), 2);
  assert.equal(noteLength("Chào bạn"), 8);
  assert.equal(noteLength("🎾"), 1);
});

test("Every joining sentence is in Vietnamese too, without an empty one, and no emoji", () => {
  const en = Object.keys(clubJoin.en).sort();
  assert.deepEqual(Object.keys(clubJoin.vi).sort(), en);
  for (const lang of ["en", "vi"] as const) {
    for (const [k, v] of Object.entries(clubJoin[lang])) {
      assert.ok(String(v).trim(), `${lang}.${k} is empty`);
      assert.ok(!/\p{Extended_Pictographic}/u.test(String(v)), `${lang}.${k} has an emoji`);
    }
  }
});

test("A club this app's API doesn't serve (404): its own website, never a silent bounce to Home", () => {
  assert.equal(inviteStep({ signedIn: true, slug: "one-day-or-day-one", failed: true, notHere: true }), "elsewhere");
  assert.equal(inviteStep({ signedIn: true, slug: null, failed: true, notHere: true }), "enter");
  assert.equal(inviteStep({ signedIn: false, slug: "one-day-or-day-one", notHere: true }), "signin");
  assert.equal(isNotHere({ status: 404, code: "club_not_found" }), true);
  assert.equal(isNotHere({ status: 0, code: "network" }), false);
  assert.equal(isNotHere(null), false);
  assert.equal(clubSiteUrl("one-day-or-day-one"), "https://one-day-or-day-one.luvallplay.com");
});

test("A club known only by its address is named in words", () => {
  assert.equal(nameFromSlug("one-day-or-day-one"), "One day or day one");
  assert.equal(nameFromSlug("harbour"), "Harbour");
});
