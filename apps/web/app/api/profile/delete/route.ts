import { clubShortName } from "@/lib/club-brand";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getPlayerFromRequest } from "@/lib/player-auth";
import { deletePlayerAccount, setPlayerAvatar } from "@/lib/player-db";
import { clearPlayerCookies } from "@/lib/player-cookies";
import { sendAdminAlertEmail } from "@/lib/player-email";
import { endPlayerArena } from "@/lib/arena-db";
import { db } from "@/lib/admin-access";
import { sql } from "@/lib/database";
import { forgetMarket } from "@/lib/marketplace/data-rights";
import { errorLabel, forgetSocial } from "@/lib/social/data-rights";
import { isLastOwner } from "@/lib/admin-roles";
import { forgetAppleSignIn } from "@/lib/app-apple";
import { forgetPushDevices } from "@/lib/app-push";
import { finishAccountData, forgetAccountData, forgetAvatar } from "@/lib/account-data";
import { runAsClub } from "@/lib/tenant-context";
import { stopAutoRenewForDeletedAccount } from "@/lib/membership-self-service";

const bodySchema = z.object({ confirm: z.literal("DELETE") });

export async function POST(request: Request) {
  const player = await getPlayerFromRequest(request);
  if (!player) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  try {
    bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "confirm" }, { status: 400 });
  }
  // The club must always have an owner: the last one hands over first.
  if (await isLastOwner(db, player.id)) return NextResponse.json({ error: "last_owner" }, { status: 409 });
  // First of all, an auto-renewing membership is set to end with its paid
  // period (lib/membership-self-service.ts). The membership stays as a
  // payment record but the sign-in goes, so one left renewing would keep
  // charging someone who can no longer stop it. If the payment provider
  // can't, nothing is deleted: the account stays as it was and they can try again.
  try {
    await stopAutoRenewForDeletedAccount(player.email, { asClub: runAsClub });
  } catch (err) {
    // The error's name and code only: a provider's message can name the person.
    console.error(`[profile] account not deleted: its auto-renewing membership couldn't be set to stop: ${errorLabel(err)}`);
    return NextResponse.json({ error: "delete_failed" }, { status: 500 });
  }
  // Their Marketplace data goes first (a listing's photo can't be deleted
  // while the listing uses it), then their Social data. If either can't,
  // nothing more is done: the account stays as it was, still signed in, and
  // the person can try again.
  try {
    await forgetMarket(sql, player.id);
  } catch (err) {
    // The error's name and code only: a store's message can carry a photo's URL, which names the account.
    console.error(`[profile] account not deleted: its Marketplace data couldn't be removed: ${errorLabel(err)}`);
    return NextResponse.json({ error: "delete_failed" }, { status: 500 });
  }
  try {
    await forgetSocial(sql, player.id);
  } catch (err) {
    // The error's name and code only: a store's message can carry a photo's URL, which names the account.
    console.error(`[profile] account not deleted: its Social data couldn't be removed: ${errorLabel(err)}`);
    return NextResponse.json({ error: "delete_failed" }, { status: 500 });
  }
  // Then what the account left in every club and in its own tables (lib/account-data.ts), the same way.
  try {
    await forgetAccountData(sql, player, { asClub: runAsClub });
  } catch (err) {
    console.error(`[profile] account not deleted: its data couldn't be removed: ${errorLabel(err)}`);
    return NextResponse.json({ error: "delete_failed" }, { status: 500 });
  }
  await endPlayerArena(player.id).catch((err) => console.error("[profile] arena cleanup failed:", err));
  // The profile picture goes with the account; its file too, unless a child-safety report or another account
  // refers to it (lib/account-data.ts forgetAvatar). A file the store can't remove is recorded for the retry.
  await forgetAvatar(sql, player.id, await setPlayerAvatar(player.id, null).catch(() => null));
  await deletePlayerAccount(player.id);
  // Once more, now that no request of theirs can sign in: anything sent while the account was going.
  await forgetMarket(sql, player.id).catch((err) => console.error(`[profile] second Marketplace sweep failed: ${errorLabel(err)}`));
  await forgetSocial(sql, player.id, { carry: false }).catch((err) => console.error(`[profile] second Social sweep failed: ${errorLabel(err)}`));
  await forgetPushDevices(player.id, { all: true });
  await forgetAppleSignIn(player.id);
  // Last, the final pass: also the event forgetAppleSignIn records, and the notification choices (only now the account row is scrubbed).
  // Never throws; a failure is logged as needing action (lib/account-data.ts).
  await finishAccountData(sql, player, { asClub: runAsClub });
  await sendAdminAlertEmail({
    subject: `Account deleted: ${player.email}`,
    heading: "A player deleted their account",
    lines: [`${player.firstName} ${player.lastName} (${player.email}) deleted their ${clubShortName()} account. Their payment records are kept.`],
  }).catch((err) => console.error("[profile] delete alert failed:", err));
  const response = NextResponse.json({ ok: true });
  clearPlayerCookies(response);
  return response;
}
