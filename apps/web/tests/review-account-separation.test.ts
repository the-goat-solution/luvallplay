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
