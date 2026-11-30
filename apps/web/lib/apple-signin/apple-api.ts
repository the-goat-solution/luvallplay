// Apple's two server calls for Sign in with Apple:
// - swapping the sign-in's one-time code for a refresh token (/auth/token),
//   kept sealed so the link can be revoked later;
// - revoking that token when the account is deleted (/auth/revoke), which
//   App Review requires (guideline 5.1.1(v)).
// Both need a "client secret": a short-lived ES256 JWT signed with the team's
// Sign in with Apple key. Nothing here logs a token, a code or the key.
import { createPrivateKey, sign } from "node:crypto";
import { APPLE_ISSUER, type AppleConfig } from "./config.ts";
import type { FetchLike } from "./verify.ts";

const SECRET_LIFETIME_S = 5 * 60;

export function appleClientSecret(config: Pick<AppleConfig, "teamId" | "keyId" | "privateKey">, clientId: string, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const signing = `${enc({ alg: "ES256", kid: config.keyId, typ: "JWT" })}.${enc({ iss: config.teamId, iat, exp: iat + SECRET_LIFETIME_S, aud: APPLE_ISSUER, sub: clientId })}`;
  const signature = sign("sha256", Buffer.from(signing), { key: createPrivateKey(config.privateKey), dsaEncoding: "ieee-p1363" });
  return `${signing}.${signature.toString("base64url")}`;
}

function form(fields: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(5000),
  };
}

/** The refresh token for a sign-in's code, or null when Apple won't give one (the sign-in itself still stands). */
export async function exchangeAppleCode(config: AppleConfig, clientId: string, code: string, fetchImpl: FetchLike = fetch as FetchLike): Promise<string | null> {
  const res = await fetchImpl(`${config.base}/auth/token`, form({ client_id: clientId, client_secret: appleClientSecret(config, clientId), code, grant_type: "authorization_code" }));
  if (!res.ok) {
    console.warn(`[apple-signin] Apple didn't swap the sign-in code (${res.status})`);
    return null;
  }
  const body = (await res.json()) as { refresh_token?: unknown };
  return typeof body.refresh_token === "string" && body.refresh_token.length <= 4000 ? body.refresh_token : null;
}

/** Tells Apple the link is gone. True when Apple accepted it. */
export async function revokeAppleToken(config: AppleConfig, clientId: string, refreshToken: string, fetchImpl: FetchLike = fetch as FetchLike): Promise<boolean> {
  const res = await fetchImpl(`${config.base}/auth/revoke`, form({ client_id: clientId, client_secret: appleClientSecret(config, clientId), token: refreshToken, token_type_hint: "refresh_token" }));
  if (!res.ok) console.warn(`[apple-signin] Apple didn't accept the revoke (${res.status})`);
  return res.ok;
}
