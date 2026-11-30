// The App Store / Play review sign-in code (build plan §4.3, Apple 2.1).
//
// Store reviewers can't read our email, so one review address may sign in
// with a fixed code. Production holds only the address and the SHA-256 of the
// code, never the code itself:
//
//   REVIEW_SIGNIN_EMAIL        the review account's address
//   REVIEW_SIGNIN_CODE_SHA256  hex SHA-256 of the 6-digit code
//
// Off unless both are set and well formed. The code is checked inside the
// normal sign-in (lib/player-auth.ts verifyEmailCode), after the attempt is
// claimed, so the usual limits apply; no email is sent to the address
// (lib/player-email.ts); and the account can never hold an admin or owner
// role (lib/admin-roles.ts). Setup and switching off:
// docs/plans/store/review-signin.md.
//
// No extensionless relative imports: lib/admin-roles.ts imports this and the
// grant script loads that file directly with Node.

import crypto from "node:crypto";

type Env = Record<string, string | undefined>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

function normalize(raw: string): string {
  return raw.trim().toLowerCase();
}

export type ReviewSignIn = { email: string; codeHash: Buffer };

/** The review sign-in settings, or null when the feature is off (either setting missing or malformed). */
export function reviewSignIn(env: Env = process.env): ReviewSignIn | null {
  const email = normalize(env.REVIEW_SIGNIN_EMAIL ?? "");
  const hash = normalize(env.REVIEW_SIGNIN_CODE_SHA256 ?? "");
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return null;
  if (!SHA256_HEX.test(hash)) return null;
  return { email, codeHash: Buffer.from(hash, "hex") };
}

/** True when the feature is on and this is the review account's address. */
export function isReviewAccountEmail(email: string | null | undefined, env: Env = process.env): boolean {
  const config = reviewSignIn(env);
  return config !== null && typeof email === "string" && normalize(email) === config.email;
}

/**
 * True when the feature is on, the email is the review address and
 * sha256(code) matches. Compared with timingSafeEqual on two 32-byte digests.
 */
export function reviewCodeMatches(email: string, code: string, env: Env = process.env): boolean {
  const config = reviewSignIn(env);
  if (!config || normalize(email) !== config.email) return false;
  const typed = crypto.createHash("sha256").update(code).digest();
  return typed.length === config.codeHash.length && crypto.timingSafeEqual(typed, config.codeHash);
}
