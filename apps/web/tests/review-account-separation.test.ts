// The store review account is a test account (lib/review-signin.ts): it must
// never count as a real player in a club's admin lists, roster or capacity.
// This checks the SQL predicate the member queries share (lib/db.ts
// memberIsRealSql / memberCountsSql); no database needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { memberCountsSql, memberIsRealSql } from "../lib/db.ts";

const HASH = "a".repeat(64);
const saved = { email: process.env.REVIEW_SIGNIN_EMAIL, hash: process.env.REVIEW_SIGNIN_CODE_SHA256 };
function withReview(email: string | undefined, fn: () => void) {
  if (email === undefined) { delete process.env.REVIEW_SIGNIN_EMAIL; delete process.env.REVIEW_SIGNIN_CODE_SHA256; }
  else { process.env.REVIEW_SIGNIN_EMAIL = email; process.env.REVIEW_SIGNIN_CODE_SHA256 = HASH; }
  try { fn(); } finally {
    if (saved.email === undefined) delete process.env.REVIEW_SIGNIN_EMAIL; else process.env.REVIEW_SIGNIN_EMAIL = saved.email;
    if (saved.hash === undefined) delete process.env.REVIEW_SIGNIN_CODE_SHA256; else process.env.REVIEW_SIGNIN_CODE_SHA256 = saved.hash;
  }
}

test("with the review sign-in on, the review address is left out of member queries", () => {
  withReview("App.Reviewer@Review.Example", () => {
    assert.equal(memberIsRealSql(), "lower(trim(memberships.email)) <> 'app.reviewer@review.example'");
    assert.equal(memberIsRealSql("m"), "lower(trim(m.email)) <> 'app.reviewer@review.example'");
  });
});

test("the address is quoted safely in the SQL", () => {
  withReview("o'brien@review.example", () => {
    assert.match(memberIsRealSql(), /<> 'o''brien@review\.example'$/);
  });
});

test("with the review sign-in off, nothing is left out", () => {
  withReview(undefined, () => assert.equal(memberIsRealSql(), "TRUE"));
});

test("a member counts for a day when not absent and not the review account", () => {
  withReview("app.reviewer@review.example", () => {
    const sql = memberCountsSql("$1::date", "m");
    assert.match(sql, /player_absences/);
    assert.match(sql, /lower\(trim\(m\.email\)\) <> 'app\.reviewer@review\.example'$/);
  });
});

// ── Finance ledger ────────────────────────────────────────────────────────
import { withoutReviewAccount } from "../lib/finance-db.ts";
import { lineForOfflineInvoice } from "../lib/finance-stripe.ts";

test("the review account's payments are left out of the finance ledger", () => {
  withReview("app.reviewer@review.example", () => {
    const lines = [
      { id: 1, email: "App.Reviewer@review.example" },
      { id: 2, email: "kai@club.example" },
      { id: 3, email: null },
      { id: 4 },
    ];
    assert.deepEqual(withoutReviewAccount(lines).map((l) => l.id), [2, 3, 4]);
  });
  withReview(undefined, () => assert.equal(withoutReviewAccount([{ email: "app.reviewer@review.example" }]).length, 1, "feature off: nothing is left out"));
});

test("a cash invoice carries who paid, so the ledger can leave the review account out", () => {
  const invoice = {
    id: "in_1",
    status: "paid",
    total: 1000,
    created: 1_765_000_000,
    status_transitions: { paid_at: 1_765_000_000 },
    customer_name: "App Reviewer",
    customer_email: null,
    metadata: { source: "cash", type: "casual", sessionDate: "2026-12-11", email: "app.reviewer@review.example" },
    lines: { data: [] },
  } as never;
  const line = lineForOfflineInvoice(invoice, "Pacific/Auckland");
  assert.equal(line?.email, "app.reviewer@review.example");
  assert.equal(line?.method, "cash");
});
