// Which action a membership gets on the membership screen (screens/membership/action.ts),
// and what the "Me" cards say about it (screens/me/standing.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { membershipAction, type ActionInput } from "../src/screens/membership/action.ts";
import { standingKind } from "../src/screens/me/standing.ts";

const m = (over: Partial<ActionInput> = {}): ActionInput => ({ status: "active", recurring: true, cancelAtPeriodEnd: false, method: "card", continuation: null, periodEnd: "2026-12-30", ...over });

test("active, auto-renewing: nothing to do, card update only through the card row", () => {
  assert.deepEqual(membershipAction(m()), { action: "none", updateCard: false });
});
test("active, one time: renew or turn on auto-renew", () => {
  assert.deepEqual(membershipAction(m({ recurring: false })), { action: "renew", updateCard: false });
  assert.equal(membershipAction(m({ recurring: false, continuation: { plan: "monthly", periodStart: null, periodEnd: null, recurring: false } })).action, "none");
});
test("past due: pay the overdue amount, and Update card (the portal) beside it, whether or not a card is saved", () => {
  assert.deepEqual(membershipAction(m({ status: "past_due" })), { action: "pay_overdue", updateCard: true });
});
test("ending (turned off): resume", () => {
  assert.equal(membershipAction(m({ status: "ending", cancelAtPeriodEnd: true })).action, "resume");
});
test("upcoming: nothing", () => {
  assert.equal(membershipAction(m({ status: "upcoming" })).action, "none");
});
test("cash or bank transfer: no overdue bill, but a one-time membership can still be renewed by card", () => {
  for (const method of ["cash", "bank_transfer"]) {
    assert.deepEqual(membershipAction(m({ method, status: "past_due", recurring: false })), { action: "none", updateCard: false });
    assert.deepEqual(membershipAction(m({ method, recurring: false })), { action: "renew", updateCard: false });
  }
});
test("past due but not an auto-renewing subscription: no overdue bill to pay", () => {
  assert.equal(membershipAction(m({ status: "past_due", recurring: false })).action, "none");
});

test("Me's cards: a past-due membership never says it renews, and has no date line", () => {
  assert.equal(standingKind({ status: "past_due", autoRenews: true }), "past_due");
  assert.equal(standingKind({ status: "past_due", autoRenews: false }), "past_due");
  assert.equal(standingKind({ status: "active", autoRenews: true }), "renews");
  assert.equal(standingKind({ status: "active", autoRenews: false }), "ends");
  assert.equal(standingKind({ status: "ending", autoRenews: false }), "ends");
  assert.equal(standingKind({ status: "upcoming", autoRenews: true }), "starts");
});
