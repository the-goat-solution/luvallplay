// Checking a Sign in with Apple identity token (a JWT signed by Apple).
//
// Everything is checked here, nothing is taken on trust from the app:
// - the signature, RS256 only, with one of Apple's published keys (JWKS,
//   https://appleid.apple.com/auth/keys, kept for an hour and fetched again
//   when a token names a key we haven't seen);
// - `iss` is Apple, `aud` is one of our client ids (the bundle id), `exp` is
//   in the future, `iat` is recent (a token older than 10 minutes isn't
//   accepted even if Apple's `exp` is later);
// - `nonce` is the SHA-256 of the random value the app made for this one
//   sign-in, so a token taken from somewhere else can't be used here;
// - the email is only ever used when Apple says it is verified.
//
// Each token is used once: see `claimToken` in ./identities.ts.
import { createHash, createPublicKey, verify as verifySignature, type JsonWebKey } from "node:crypto";
import { APPLE_ISSUER } from "./config.ts";

export const MAX_TOKEN_AGE_S = 10 * 60;
const CLOCK_SKEW_S = 60;
const KEYS_TTL_MS = 60 * 60 * 1000;
const KEYS_REFETCH_MS = 60 * 1000;

export type AppleTokenReason = "malformed" | "algorithm" | "unknown_key" | "signature" | "issuer" | "audience" | "expired" | "too_old" | "nonce" | "subject";

export class AppleTokenError extends Error {
  readonly reason: AppleTokenReason;
  constructor(reason: AppleTokenReason) {
    super(`Apple identity token refused: ${reason}`);
    this.name = "AppleTokenError";
    this.reason = reason;
  }
}

export type AppleIdentity = {
  /** Apple's stable id for this person and our team. */
  sub: string;
  /** Present only when Apple says it is verified; lower-cased. */
  email: string | null;
  /** An Apple "Hide My Email" relay address (…@privaterelay.appleid.com). */
  privateEmail: boolean;
  /** Which of our client ids the token was for. */
  aud: string;
  /** When the token stops being valid (seconds since 1970). */
  exp: number;
};

type Jwk = JsonWebKey & { kid?: string; alg?: string; kty?: string; use?: string };
export type FetchLike = (url: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

let keyCache: { base: string; at: number; keys: Jwk[] } | null = null;

/** For tests: forget Apple's keys. */
export function resetAppleKeys(): void {
  keyCache = null;
}

async function appleKeys(base: string, fetchImpl: FetchLike, now: number, refresh: boolean): Promise<Jwk[]> {
  const fresh = keyCache && keyCache.base === base && now - keyCache.at < (refresh ? KEYS_REFETCH_MS : KEYS_TTL_MS);
  if (fresh) return keyCache!.keys;
  const res = await fetchImpl(`${base}/auth/keys`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Apple's keys answered ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(body.keys) ? body.keys.filter((k) => k && k.kty === "RSA" && typeof k.kid === "string") : [];
  keyCache = { base, at: now, keys };
  return keys;
}

function part<T>(segment: string): T {
  try {
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as T;
  } catch {
    throw new AppleTokenError("malformed");
  }
}

const truthy = (v: unknown) => v === true || v === "true";

export const sha256Hex = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

/**
 * The identity in `token`, or an AppleTokenError saying why not.
 * `rawNonce` is the value the app made and sent with the token (Apple holds only its SHA-256).
 */
export async function verifyAppleIdentityToken(
  token: string,
  rawNonce: string,
  options: { clientIds: readonly string[]; base: string; fetch?: FetchLike; now?: number },
): Promise<AppleIdentity> {
  const nowMs = options.now ?? Date.now();
  const now = Math.floor(nowMs / 1000);
  const fetchImpl = options.fetch ?? (fetch as FetchLike);

  const segments = typeof token === "string" ? token.split(".") : [];
  if (segments.length !== 3 || segments.some((s) => !/^[A-Za-z0-9_-]+$/.test(s))) throw new AppleTokenError("malformed");
  const [head, body, signature] = segments;
  const header = part<{ alg?: unknown; kid?: unknown }>(head);
  // RS256 only: never "none", never an HMAC that would make Apple's public key a shared secret.
  if (header.alg !== "RS256") throw new AppleTokenError("algorithm");
  if (typeof header.kid !== "string" || !header.kid) throw new AppleTokenError("malformed");

  let jwk = (await appleKeys(options.base, fetchImpl, nowMs, false)).find((k) => k.kid === header.kid);
  // A key Apple has started using since we last looked.
  if (!jwk) jwk = (await appleKeys(options.base, fetchImpl, nowMs, true)).find((k) => k.kid === header.kid);
  if (!jwk || (jwk.alg && jwk.alg !== "RS256")) throw new AppleTokenError("unknown_key");

  let good = false;
  try {
    const key = createPublicKey({ key: jwk, format: "jwk" });
    good = verifySignature("RSA-SHA256", Buffer.from(`${head}.${body}`), key, Buffer.from(signature, "base64url"));
  } catch {
    good = false;
  }
  if (!good) throw new AppleTokenError("signature");

  const claims = part<Record<string, unknown>>(body);
  if (claims.iss !== APPLE_ISSUER) throw new AppleTokenError("issuer");
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const aud = auds.find((a): a is string => typeof a === "string" && options.clientIds.includes(a));
  if (!aud) throw new AppleTokenError("audience");
  const exp = Number(claims.exp);
  const iat = Number(claims.iat);
  if (!Number.isFinite(exp) || exp + CLOCK_SKEW_S <= now) throw new AppleTokenError("expired");
  if (!Number.isFinite(iat) || iat > now + CLOCK_SKEW_S || now - iat > MAX_TOKEN_AGE_S) throw new AppleTokenError("too_old");
  if (typeof rawNonce !== "string" || !rawNonce || typeof claims.nonce !== "string" || claims.nonce !== sha256Hex(rawNonce)) throw new AppleTokenError("nonce");
  const sub = claims.sub;
  if (typeof sub !== "string" || !/^[A-Za-z0-9._-]{1,255}$/.test(sub)) throw new AppleTokenError("subject");

  const rawEmail = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  // An email Apple doesn't vouch for is never used, for anything.
  const email = rawEmail && truthy(claims.email_verified) && rawEmail.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null;
  const privateEmail = truthy(claims.is_private_email) || (email?.endsWith("@privaterelay.appleid.com") ?? false);
  return { sub, email, privateEmail, aud, exp };
}
