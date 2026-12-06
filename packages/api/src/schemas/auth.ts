// Sign-in.
// Optional fields are .nullish(): clients send null for empty state (see
// apps/web/lib/auth-schemas.ts for the bug that taught us this).
import { z } from "zod";
import { accountLangSchema, langSchema } from "./common.ts";

export const emailStartRequest = z.object({
  email: z.string().trim().email().max(200),
  lang: langSchema.nullish(),
  turnstileToken: z.string().max(4000).nullish(),
});

export const emailVerifyRequest = z.object({
  email: z.string().trim().email().max(200),
  code: z.string().trim().min(6).max(12),
  phoneProof: z.string().max(400).nullish(),
});

/**
 * The cutover's one-time session handover (phase-4-cutover.md §4.1): the
 * website, signed in, sends the browser to the app with a single-use,
 * 60-second token, which the app swaps here for its own session.
 * The shape of the token is exact (32 random bytes, base64url).
 */
export const handoverRequest = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

/**
 * Which ways of signing in this server offers beyond the email code.
 * `apple`: Sign in with Apple is set up here (the store app on iPhone and
 * iPad shows its button only then).
 * `recaptchaSiteKey`: text-message sign-in is on (the free texts are not used
 * up) and this is the public reCAPTCHA key the app solves before it asks for a
 * text; null or missing: no phone option.
 */
export const signInMethodsResponse = z.object({
  apple: z.boolean(),
  recaptchaSiteKey: z.string().nullish(),
});

/**
 * Which store app versions may still run (lib/app-version-policy.ts on the server). Per store: `minimum` (a
 * version like "2.1.2"; an older store app shows "Update needed" and nothing else), `latest` (an older one is
 * only nudged, and can dismiss it) and `storeUrl` (where "Update" goes). Any of them null: not set.
 * Read by the store app (2.1.2 and later); older apps never ask.
 */
export const appVersionStore = z.object({
  minimum: z.string().nullable(),
  latest: z.string().nullable(),
  storeUrl: z.string().nullable(),
});
export const appVersionPolicyResponse = z.object({
  ios: appVersionStore,
  android: appVersionStore,
});
export type AppVersionPolicy = z.infer<typeof appVersionPolicyResponse>;

/**
 * Sign in with Apple, from the store app on iPhone and iPad. `identityToken`
 * and `authorizationCode` are what Apple gave the app; `nonce` is the random
 * value the app made for this one sign-in (Apple's token holds its SHA-256).
 * Apple sends the person's name only the first time they sign in to the app:
 * `givenName` and `familyName` are then filled, and null after.
 */
export const appleSignInRequest = z.object({
  identityToken: z.string().min(20).max(8000),
  authorizationCode: z.string().max(1000).nullish(),
  nonce: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/),
  givenName: z.string().max(200).nullish(),
  familyName: z.string().max(200).nullish(),
});

/** A new session. `token` is shown once: the app keeps it and sends it as `Authorization: Bearer`. */
export const sessionCreatedResponse = z.object({
  ok: z.literal(true),
  token: z.string(),
  /** ISO time the session ends if it is never used again (it slides while in use). */
  expiresAt: z.string(),
  /** The account has no name yet: ask for one before anything else. */
  needsDetails: z.boolean(),
  /** The phone number from a text-message sign-in already belongs to another account. */
  phoneTaken: z.boolean(),
});

export const smsStartRequest = z.object({
  phone: z.string().trim().min(6).max(30),
  recaptchaToken: z.string().min(10).max(4000),
  purpose: z.enum(["login", "phone_confirm"]).nullish(),
});
export const smsStartResponse = z.object({
  ok: z.literal(true),
  sessionInfo: z.string(),
  phone: z.string(),
});

export const smsVerifyRequest = z.object({
  sessionInfo: z.string().min(10).max(4000),
  code: z.string().trim().min(6).max(12),
  purpose: z.enum(["login", "phone_confirm"]).nullish(),
});
/**
 * One of three outcomes:
 * - signed in: `token`, `expiresAt`, `needsDetails`;
 * - a number with no account yet: `needsEmail` and a `phoneProof` to send with the email code;
 * - `purpose: "phone_confirm"`: just `ok`.
 */
export const smsVerifyResponse = z.object({
  ok: z.literal(true),
  token: z.string().optional(),
  expiresAt: z.string().optional(),
  needsDetails: z.boolean().optional(),
  needsEmail: z.boolean().optional(),
  phoneProof: z.string().optional(),
});

export const logoutRequest = z.object({
  /** Sign out every device, not only this one. */
  all: z.boolean().nullish(),
  /** The store app: this device's push address, so it stops receiving notifications too. */
  pushToken: z.string().max(4096).nullish(),
});

export const playerSchema = z.object({
  id: z.number().int(),
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  displayName: z.string(),
  lang: langSchema,
  /** The language the account chose, Chinese included (a new field: older apps read `lang`). */
  uiLang: accountLangSchema,
  avatarUrl: z.string().nullable(),
  phoneVerified: z.boolean(),
});
export const sessionResponse = z.object({
  player: playerSchema,
  /** ISO time this session signed in (admin step-up counts from here). */
  signedInAt: z.string(),
});
