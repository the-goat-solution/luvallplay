// The players' app's account settings (/api/v1/app/account/...): the same
// changes the website's Settings page makes, from the same functions.
import { revalidateTag } from "next/cache";
import { finishAccountData, forgetAccountData, forgetAvatar } from "./account-data";
import { audit, db as adminDb } from "./admin-access";
import { createHandoff, getAccess, hasAdminAccess, isLastOwner, isStepUpFresh } from "./admin-roles";
import { endPlayerArena } from "./arena-db";
import type { AppSession } from "./app-api";
import { forgetAppleSignIn } from "./app-apple";
import { forgetPushDevices } from "./app-push";
import { sql } from "./database";
import { moderateBytes, type ModerationResult } from "./photo-moderation";
import { deletePlayerAccount, setPlayerAvatar } from "./player-db";
import { sendAdminAlertEmail } from "./player-email";
import { EVENTS, createApiToken, createWebhookEndpoint, isAllowedWebhookUrl, listApiTokens, listWebhookEndpoints, type Scope, type WebhookEvent } from "./webhooks";
import { deletePublicBlobs } from "./public-blob";
import { forgetMarket } from "./marketplace/data-rights";
import { errorLabel, forgetSocial } from "./social/data-rights";
import { publicStorage } from "./storage";
import { runAsClub } from "./tenant-context";
import { countUpload } from "./usage-hooks";

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/webp": "webp", "image/png": "png" };

/**
 * What kind of image these bytes really are, read from their first bytes:
 * JPEG, PNG or WebP, or null for anything else. The type a caller declares
 * (a data URL's prefix, a form file's type) is only their word for it: a
 * file is stored and served as what it is, or not at all.
 */
export function sniffImageType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  const starts = (sig: number[], at = 0) => bytes.length >= at + sig.length && sig.every((b, i) => bytes[at + i] === b);
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

export type AvatarCheck = { ok: true; type: string; ext: string } | { ok: false; status: 400; code: "bad_type" | "too_large" | "not_allowed" };

/**
 * Whether these bytes may become a profile picture, for the app's route and
 * the website's (/api/profile/avatar) alike: a real JPEG, PNG or WebP (by
 * its bytes), at most 2 MB, and not rejected by the image check the Gallery
 * and posts use (SafeSearch). A profile picture shows in every club the
 * person is in, with nobody looking at it first.
 *
 * Only a positive "rejected" refuses. When the check isn't set up
 * (GOOGLE_VISION_ENABLED unset), fails, or is merely unsure, the picture is
 * taken as before: a profile picture has no "held for an admin" state, and
 * a missing setting must not stop everyone's uploads. It can still be
 * reported from the player's card.
 */
export async function checkAvatar(bytes: Buffer, moderate: (bytes: Buffer) => Promise<ModerationResult> = moderateBytes): Promise<AvatarCheck> {
  const type = sniffImageType(bytes);
  if (!type) return { ok: false, status: 400, code: "bad_type" };
  if (bytes.length > MAX_BYTES) return { ok: false, status: 400, code: "too_large" };
  const verdict = await moderate(bytes);
  if (verdict.reason === "checked" && verdict.status === "rejected") return { ok: false, status: 400, code: "not_allowed" };
  return { ok: true, type, ext: TYPES[type] };
}

/** The public leaderboard and photo credits show names and pictures: refresh them after a change. */
export function refreshLeaderboard(): void {
  try {
    revalidateTag("leaderboard", { expire: 0 });
  } catch {
    // Outside a request (tests).
  }
}

export type PhotoResult = { ok: true; url: string } | { ok: false; status: number; code: string };

/**
 * A profile picture from a data URL the app made (already cut square and
 * shrunk), with the website's rules (checkAvatar): really a JPEG, WebP or
 * PNG, at most 2 MB, not rejected by the image check; stored in the public
 * Blob store. The old picture is removed.
 */
export async function savePhoto(playerId: number, dataUrl: string): Promise<PhotoResult> {
  const m = /^data:(image\/(?:jpeg|webp|png));base64,(.+)$/.exec(dataUrl);
  if (!m) return { ok: false, status: 400, code: "bad_type" };
  const bytes = Buffer.from(m[2], "base64");
  if (bytes.length === 0) return { ok: false, status: 400, code: "bad_type" };
  if (bytes.length > MAX_BYTES) return { ok: false, status: 400, code: "too_large" };
  if (!publicStorage().configured()) return { ok: false, status: 503, code: "not_configured" };
  // The real type (not the data URL's word for it) and the image check, before anything is stored.
  const checked = await checkAvatar(bytes);
  if (!checked.ok) return checked;
  const blob = await publicStorage().put(`avatars/${playerId}/avatar.${checked.ext}`, bytes, { contentType: checked.type });
  await countUpload(bytes.length);
  const old = await setPlayerAvatar(playerId, blob.url);
  if (old !== blob.url) await deletePublicBlobs([old]);
  refreshLeaderboard();
  return { ok: true, url: blob.url };
}

export async function removePhoto(playerId: number): Promise<void> {
  const old = await setPlayerAvatar(playerId, null);
  await deletePublicBlobs([old]);
  refreshLeaderboard();
}

export type HandoffResult = { ok: true; url: string; expiresInSeconds: number } | { ok: false; status: 403; code: "forbidden" | "step_up" };

/**
 * The app's "Club admin" button: the same single-use link as the web's
 * /api/admin/handoff (needs an admin role and a sign-in within 12 hours),
 * audited the same way.
 */
export async function adminHandoff(session: AppSession, requestUrl: string): Promise<HandoffResult> {
  const { player, signedInAt } = session;
  const access = await getAccess(adminDb, player.id, player.email);
  if (!hasAdminAccess(access)) return { ok: false, status: 403, code: "forbidden" };
  if (!isStepUpFresh(signedInAt)) return { ok: false, status: 403, code: "step_up" };
  const { token, expiresInSeconds } = await createHandoff(adminDb, player.id, signedInAt);
  const ctx = { kind: "player" as const, player: { id: player.id, email: player.email, firstName: player.firstName, lastName: player.lastName }, access, signedInAt, stepUpFresh: true };
  await audit(ctx, { action: "admin.handoff_created", target: `player:${player.id}` });
  return { ok: true, url: new URL(`/admin/handoff?token=${encodeURIComponent(token)}`, requestUrl).toString(), expiresInSeconds };
}

/**
 * Deleting the account, as the website's /api/profile/delete: the club keeps
 * an owner, the arena and the picture go, every session ends, the admins hear.
 *
 * Their Marketplace data goes first (lib/marketplace/data-rights.ts: before
 * Social's, because a listing's photo can't be deleted while the listing
 * uses it), then their Social data (lib/social/data-rights.ts), then what the
 * account left in every club and in the account's own tables
 * (lib/account-data.ts). If any fails nothing else is done:
 * `500 delete_failed`, the account row as it was and still signed in, so the
 * person can try again. Nobody is signed out with their posts or listings
 * still online. All run once more at the end, for anything written while the
 * account was going (the final pass also removes the notification choices).
 * A profile picture a child-safety report or another account refers to stays
 * in the store (the account loses it).
 */
export async function deleteAccount(player: AppSession["player"]): Promise<{ ok: true } | { ok: false; status: 409; code: "last_owner" } | { ok: false; status: 500; code: "delete_failed" }> {
  if (await isLastOwner(adminDb, player.id)) return { ok: false, status: 409, code: "last_owner" };
  // First of all, an auto-renewing membership is set to end with its paid
  // period (lib/membership-self-service.ts). The membership stays as a
  // payment record but the sign-in goes, so one left renewing would keep
  // charging someone who can no longer stop it. If the payment provider
  // can't, nothing is deleted: `500 delete_failed`, as below.
  try {
    const { stopAutoRenewForDeletedAccount } = await import("./membership-self-service");
    await stopAutoRenewForDeletedAccount(player.email, { asClub: runAsClub });
  } catch (err) {
    // The error's name and code only: a provider's message can name the person.
    console.error(`[app-api] account not deleted: its auto-renewing membership couldn't be set to stop: ${errorLabel(err)}`);
    return { ok: false, status: 500, code: "delete_failed" };
  }
  try {
    await forgetMarket(sql, player.id);
  } catch (err) {
    // The error's name and code only: a store's message can carry a photo's URL, which names the account.
    console.error(`[app-api] account not deleted: its Marketplace data couldn't be removed: ${errorLabel(err)}`);
    return { ok: false, status: 500, code: "delete_failed" };
  }
  try {
    await forgetSocial(sql, player.id);
  } catch (err) {
    // The error's name and code only: a store's message can carry a photo's URL, which names the account.
    console.error(`[app-api] account not deleted: its Social data couldn't be removed: ${errorLabel(err)}`);
    return { ok: false, status: 500, code: "delete_failed" };
  }
  try {
    await forgetAccountData(sql, player, { asClub: runAsClub });
  } catch (err) {
    console.error(`[app-api] account not deleted: its data couldn't be removed: ${errorLabel(err)}`);
    return { ok: false, status: 500, code: "delete_failed" };
  }
  await endPlayerArena(player.id).catch((err) => console.error("[app-api] arena cleanup failed:", err));
  // Its file too, unless a child-safety report or another account refers to it; one the store can't remove is recorded for the retry.
  await forgetAvatar(sql, player.id, await setPlayerAvatar(player.id, null).catch(() => null));
  await deletePlayerAccount(player.id);
  // Once more, now that no request of theirs can sign in: anything sent while the account was going.
  await forgetMarket(sql, player.id).catch((err) => console.error(`[app-api] second Marketplace sweep failed: ${errorLabel(err)}`));
  await forgetSocial(sql, player.id, { carry: false }).catch((err) => console.error(`[app-api] second Social sweep failed: ${errorLabel(err)}`));
  await forgetPushDevices(player.id, { all: true });
  await forgetAppleSignIn(player.id);
  // Last, the final pass: also the event forgetAppleSignIn records, and the notification choices (only now the account row is scrubbed).
  // Never throws; a failure is logged as needing action (lib/account-data.ts).
  await finishAccountData(sql, player, { asClub: runAsClub });
  refreshLeaderboard();
  await sendAdminAlertEmail({
    subject: `Account deleted: ${player.email}`,
    heading: "A player deleted their account",
    lines: [`${player.firstName} ${player.lastName} (${player.email}) deleted their account in the app. Their payment records are kept.`],
  }).catch((err) => console.error("[app-api] delete alert failed:", err));
  return { ok: true };
}

// Connected apps, with the website's limits (ten keys, five webhooks, public https only).
const MAX_TOKENS = 10;
const MAX_WEBHOOKS = 5;

export async function connectedApps(playerId: number) {
  const [tokens, webhooks] = await Promise.all([listApiTokens(playerId), listWebhookEndpoints(playerId)]);
  return { tokens, webhooks };
}

export async function newAccessKey(playerId: number, name: string, scopes: Scope[]) {
  if ((await listApiTokens(playerId)).length >= MAX_TOKENS) return { ok: false as const, status: 409 as const, code: "too_many" };
  return { ok: true as const, ...(await createApiToken(playerId, name, scopes)) };
}

export async function newWebhook(playerId: number, url: string, events: WebhookEvent[] | undefined) {
  if (!isAllowedWebhookUrl(url)) return { ok: false as const, status: 400 as const, code: "invalid_url" };
  if ((await listWebhookEndpoints(playerId)).length >= MAX_WEBHOOKS) return { ok: false as const, status: 409 as const, code: "too_many" };
  return { ok: true as const, ...(await createWebhookEndpoint(playerId, url, events ?? [...EVENTS])) };
}
