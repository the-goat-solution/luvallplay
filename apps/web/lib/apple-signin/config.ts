// Sign in with Apple: the deployment's settings (build plan §4.8, Phase 5
// step 12). Fails closed: unless every setting below is present and well
// formed, Sign in with Apple is unavailable and nothing about sign-in changes.
//
//   APPLE_SIGNIN_CLIENT_IDS   who the identity token may be for (its `aud`):
//                             the store app's bundle id, com.luvallplay.app
//                             (later a Services ID for the web), comma-separated.
//   APPLE_TEAM_ID             the Apple developer team (10 characters).
//   APPLE_SIGNIN_KEY_ID       the Sign in with Apple key's id (10 characters).
//   APPLE_SIGNIN_PRIVATE_KEY  that key (the .p8 file's text). It signs the
//                             "client secret" Apple asks for when the app swaps
//                             the sign-in's code for a refresh token, and when
//                             an account is deleted and its Apple link revoked.
//   APPLE_TOKEN_KEKS          keys that seal the refresh token before it reaches
//                             the database ("id:base64key", 32 bytes, newest
//                             first: the format of PUSH_KEKS; its own keys).
//
// APPLE_ID_BASE (tests only) points the three Apple addresses at a stand-in
// server. Only a loopback address is honoured, so it can't send a production
// server's checks anywhere else.
import { createPrivateKey } from "node:crypto";
import { parseKeks } from "../integrations/token-vault.ts";

export type Env = Record<string, string | undefined>;

export const APPLE_ISSUER = "https://appleid.apple.com";

export type AppleConfig = {
  clientIds: string[];
  teamId: string;
  keyId: string;
  privateKey: string;
  /** Where Apple's keys, token and revoke addresses live (https://appleid.apple.com, or a loopback stand-in in tests). */
  base: string;
};

const TEN = /^[A-Z0-9]{10}$/;
const CLIENT_ID = /^[A-Za-z0-9.-]{3,200}$/;

/** A loopback address for tests, or Apple's own. */
export function appleBase(env: Env = process.env): string {
  const raw = env.APPLE_ID_BASE?.trim().replace(/\/+$/, "");
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return u.origin;
    } catch {
      /* not a URL: Apple's own */
    }
  }
  return APPLE_ISSUER;
}

/** The settings, or null when any is missing or malformed (then the feature is off). */
export function appleConfig(env: Env = process.env): AppleConfig | null {
  const clientIds = (env.APPLE_SIGNIN_CLIENT_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const teamId = env.APPLE_TEAM_ID?.trim() ?? "";
  const keyId = env.APPLE_SIGNIN_KEY_ID?.trim() ?? "";
  // A key pasted into a settings page often has its line breaks as "\n".
  const privateKey = (env.APPLE_SIGNIN_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  if (!clientIds.length || !clientIds.every((id) => CLIENT_ID.test(id))) return null;
  if (!TEN.test(teamId) || !TEN.test(keyId) || !privateKey) return null;
  try {
    const key = createPrivateKey(privateKey);
    if (key.asymmetricKeyType !== "ec") return null;
  } catch {
    return null;
  }
  try {
    if (!parseKeks(env.APPLE_TOKEN_KEKS).length) return null;
  } catch {
    return null;
  }
  return { clientIds, teamId, keyId, privateKey, base: appleBase(env) };
}
