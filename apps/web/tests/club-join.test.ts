// Joining a club (build sheet item 1.2): the pure rules in
// packages/core/src/club-join.ts. A club is public (today's behaviour),
// request-to-join or private (invite only); owners and admins decide.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLUB_PRIVACY,
  DEFAULT_CLUB_PRIVACY,
  JOIN_LIMITS,
  canManageJoining,
  checkDecide,
  checkJoin,
  checkJoinRequest,
  clubVisibleTo,
  isInviteCodeShape,
  joinAction,
  joinMessage,
  listedInDirectory,
  privacyOf,
  type Joiner,
} from "@luvallplay/core/club-join";

const NOW = new Date("2026-12-07T09:00:00.000Z");
const nobody: Joiner = { member: false, disabled: false, suspended: false, pending: false };
const member: Joiner = { ...nobody, member: true };

test("three levels; every club today is public, and so is anything unknown", () => {
  assert.deepEqual(CLUB_PRIVACY, ["public", "request", "private"]);
  assert.equal(DEFAULT_CLUB_PRIVACY, "public");
  assert.equal(privacyOf(undefined), "public", "before migration 0044 there is no column: today's behaviour");
  assert.equal(privacyOf("secret"), "public");
  assert.equal(privacyOf("private"), "private");
  assert.equal(JOIN_LIMITS.message, 300);
});

test("the directory: public and request clubs when they opted in; a private club never", () => {
  for (const privacy of ["public", "request"]) {
    assert.equal(listedInDirectory({ privacy, listed: true, status: "active" }), true, privacy);
    assert.equal(listedInDirectory({ privacy, listed: false, status: "active" }), false, `${privacy} not opted in`);
    assert.equal(listedInDirectory({ privacy, listed: true, status: "suspended" }), false, `${privacy} suspended club`);
  }
  assert.equal(listedInDirectory({ privacy: "private", listed: true, status: "active" }), false);
});

test("a private club is shown to its members and to someone with its invite link only", () => {
  assert.equal(clubVisibleTo("private", { member: false, invited: false }), false);
  assert.equal(clubVisibleTo("private", { member: true, invited: false }), true);
  assert.equal(clubVisibleTo("private", { member: false, invited: true }), true);
  assert.equal(clubVisibleTo("request", { member: false, invited: false }), true);
  assert.equal(clubVisibleTo("public", { member: false, invited: false }), true);
});

test("only owners and admins decide requests and set the level", () => {
  assert.equal(canManageJoining("owner"), true);
  assert.equal(canManageJoining("admin"), true);
  for (const role of ["coach", "member", "guest", null, undefined, "platform"]) assert.equal(canManageJoining(role as string | null), false, String(role));
  assert.deepEqual(checkDecide("coach", "pending"), { ok: false, code: "forbidden" });
  assert.deepEqual(checkDecide("admin", null), { ok: false, code: "not_found" });
  assert.deepEqual(checkDecide("admin", "approved"), { ok: false, code: "decided" });
  assert.deepEqual(checkDecide("owner", "declined"), { ok: false, code: "decided" });
  assert.deepEqual(checkDecide("owner", "pending"), { ok: true });
});

test("what the invite offers: join (public, or any club with its link), ask (request), wait, or invite only", () => {
  assert.equal(joinAction("public", nobody, false), "join");
  assert.equal(joinAction("request", nobody, false), "request");
  assert.equal(joinAction("private", nobody, false), "invite_only");
  assert.equal(joinAction("request", nobody, true), "join", "the club's invite link lets someone straight in");
  assert.equal(joinAction("private", nobody, true), "join");
  assert.equal(joinAction("request", { ...nobody, pending: true }, false), "pending");
  for (const p of CLUB_PRIVACY) assert.equal(joinAction(p, member, false), "member", p);
  for (const p of CLUB_PRIVACY) {
    assert.equal(joinAction(p, { ...nobody, disabled: true }, true), "blocked", `${p}: switched off by the club`);
    assert.equal(joinAction(p, { ...nobody, suspended: true }, true), "blocked", `${p}: suspended`);
  }
});

test("joining straight away", () => {
  assert.deepEqual(checkJoin("public", nobody, false), { ok: true });
  assert.deepEqual(checkJoin("private", nobody, true), { ok: true });
  assert.deepEqual(checkJoin("request", nobody, false), { ok: false, code: "request_only" });
  assert.deepEqual(checkJoin("private", nobody, false), { ok: false, code: "invite_only" });
  assert.deepEqual(checkJoin("public", member, false), { ok: false, code: "already_member" });
  assert.deepEqual(checkJoin("public", { ...nobody, suspended: true }, false), { ok: false, code: "blocked" });
});

test("a join request: request clubs only, one open at a time, blocked people can't, a short optional note", () => {
  assert.deepEqual(checkJoinRequest("request", nobody, undefined, NOW), { ok: true, message: null });
  assert.deepEqual(checkJoinRequest("request", nobody, "  I play   Wednesdays \n", NOW), { ok: true, message: "I play Wednesdays" });
  assert.deepEqual(checkJoinRequest("request", nobody, "   ", NOW), { ok: true, message: null });
  assert.deepEqual(checkJoinRequest("request", nobody, "x".repeat(300), NOW), { ok: true, message: "x".repeat(300) });
  assert.deepEqual(checkJoinRequest("request", nobody, "x".repeat(301), NOW), { ok: false, code: "message_too_long" });
  assert.deepEqual(checkJoinRequest("public", nobody, null, NOW), { ok: false, code: "not_requestable" });
  assert.deepEqual(checkJoinRequest("private", nobody, null, NOW), { ok: false, code: "not_requestable" });
  assert.deepEqual(checkJoinRequest("request", { ...nobody, pending: true }, null, NOW), { ok: false, code: "already_pending" });
  assert.deepEqual(checkJoinRequest("request", member, null, NOW), { ok: false, code: "already_member" });
  assert.deepEqual(checkJoinRequest("request", { ...nobody, disabled: true }, null, NOW), { ok: false, code: "blocked" });
  assert.deepEqual(checkJoinRequest("request", { ...nobody, suspended: true }, null, NOW), { ok: false, code: "blocked" });
});

test("after a decline, not again for a week", () => {
  const days = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
  assert.deepEqual(checkJoinRequest("request", { ...nobody, declinedAt: days(1) }, null, NOW), { ok: false, code: "too_soon" });
  assert.deepEqual(checkJoinRequest("request", { ...nobody, declinedAt: days(6.9) }, null, NOW), { ok: false, code: "too_soon" });
  assert.deepEqual(checkJoinRequest("request", { ...nobody, declinedAt: days(7) }, null, NOW), { ok: true, message: null });
});

test("the note and the invite code's shape", () => {
  assert.deepEqual(joinMessage(42), { ok: true, message: null }, "not text: no note");
  assert.deepEqual(joinMessage("hi\u0007 there\u202e"), { ok: true, message: "hi there" });
  assert.equal(isInviteCodeShape("a".repeat(22)), true);
  assert.equal(isInviteCodeShape("Ab_-".repeat(5) + "zz"), true);
  assert.equal(isInviteCodeShape("a".repeat(21)), false);
  assert.equal(isInviteCodeShape("a".repeat(21) + "!"), false);
  assert.equal(isInviteCodeShape(12), false);
});
