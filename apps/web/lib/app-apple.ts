// Sign in with Apple for the players' app API (build plan §4.8, step 12).
// lib/apple-signin does the checking and holds the rules; this file wires it
// to the deployment's settings, the accounts and Apple.
//
// Off unless the deployment has every setting (lib/apple-signin/config.ts)
// AND the player_identities table exists. Off means `auth.methods` says so
// and `auth.apple` answers 404 "not_available": nothing else changes.
import { db } from "./admin-access";
import { exchangeAppleCode, revokeAppleToken } from "./apple-signin/apple-api";
import { appleConfig } from "./apple-signin/config";
import { claimToken, fillNameFromApple, forgetAppleIdentities, identitiesReady, resolveAppleAccount, saveRefreshToken, type Resolved } from "./apple-signin/identities";
import { openAppleToken, sealAppleToken } from "./apple-signin/seal";
import { AppleTokenError, verifyAppleIdentityToken } from "./apple-signin/verify";
import { ensurePlayerForEmail, recordPlayerEvent } from "./player-db";

export async function appleSignInAvailable(): Promise<boolean> {
  if (!appleConfig()) return false;
  try {
    return await identitiesReady(db);
  } catch {
    return false;
  }
}

export type AppleSignInBody = { identityToken: string; authorizationCode?: string | null; nonce: string; givenName?: string | null; familyName?: string | null };
export type AppleSignInResult = Resolved | { ok: false; code: "not_available" | "apple_invalid" };

export async function appleSignIn(body: AppleSignInBody): Promise<AppleSignInResult> {
  const config = appleConfig();
  if (!config || !(await identitiesReady(db))) return { ok: false, code: "not_available" };

  let identity;
  try {
    identity = await verifyAppleIdentityToken(body.identityToken, body.nonce, { clientIds: config.clientIds, base: config.base });
  } catch (err) {
    if (err instanceof AppleTokenError) {
      console.warn(`[apple-signin] ${err.message}`);
      return { ok: false, code: "apple_invalid" };
    }
    throw err;
  }
  // Used once: a copied token, sent again, is refused like a forged one.
  if (!(await claimToken(db, body.identityToken))) {
    console.warn("[apple-signin] Apple identity token refused: replayed");
    return { ok: false, code: "apple_invalid" };
  }

  const resolved = await resolveAppleAccount(db, identity, {
    accountForEmail: async (email) => {
      const { player, created } = await ensurePlayerForEmail(email, { via: "signup" });
      return { id: player.id, created };
    },
  });
  if (!resolved.ok) return resolved;

  await fillNameFromApple(db, resolved.playerId, body.givenName, body.familyName);
  // The refresh token, so the link can be revoked when the account is deleted.
  // Best effort: the sign-in stands on Apple's signed token either way.
  if (body.authorizationCode) {
    try {
      const refresh = await exchangeAppleCode(config, identity.aud, body.authorizationCode);
      if (refresh) await saveRefreshToken(db, resolved.playerId, identity.sub, sealAppleToken({ playerId: resolved.playerId, subject: identity.sub }, refresh));
    } catch (err) {
      console.error("[apple-signin] the refresh token wasn't kept (deleting this account won't revoke it with Apple):", err instanceof Error ? err.message : "unknown error");
    }
  } else {
    console.error("[apple-signin] no authorization code came with the sign-in, so no refresh token is kept");
  }
  return resolved;
}

/**
 * Deleting the account: its Apple links are revoked with Apple and removed.
 * Never in the way of the deletion: a failure is logged and it goes on.
 */
export async function forgetAppleSignIn(playerId: number): Promise<void> {
  try {
    const config = appleConfig();
    const removed = await forgetAppleIdentities(db, playerId, async ({ subject, clientId, sealed }) => {
      if (!config || !sealed) {
        // Apple still lists the app as connected for this person: say so, so it is seen and can be followed up.
        console.error(`[apple-signin] an Apple link was removed without telling Apple (${config ? "no refresh token was kept at sign-in" : "Sign in with Apple isn't configured"})`);
        return;
      }
      await revokeAppleToken(config, clientId, openAppleToken({ playerId, subject }, sealed));
    });
    if (removed) await recordPlayerEvent(playerId, "apple_unlinked", "account_deleted");
  } catch (err) {
    console.error("[apple-signin] cleanup failed:", err instanceof Error ? err.message : "unknown error");
  }
}
