// Me's `autoRenews`: true only when the membership will renew by itself.
// A past-due one won't until the overdue bill is paid, so it says no and
// the app stops promising a renewal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { autoRenewsOf } from "../lib/app-me.ts";

test("autoRenews: a subscription that isn't ending and isn't past due", () => {
  assert.equal(autoRenewsOf({ recurring: true, cancelAtPeriodEnd: false, status: "active" }), true);
  assert.equal(autoRenewsOf({ recurring: true, cancelAtPeriodEnd: false, status: "trialing" }), true);
  assert.equal(autoRenewsOf({ recurring: true, cancelAtPeriodEnd: false, status: "past_due" }), false);
  assert.equal(autoRenewsOf({ recurring: true, cancelAtPeriodEnd: true, status: "active" }), false);
  assert.equal(autoRenewsOf({ recurring: false, cancelAtPeriodEnd: false, status: "active" }), false);
});
