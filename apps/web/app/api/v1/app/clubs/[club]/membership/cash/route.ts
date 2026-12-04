import { appRoute, fail } from "@/lib/app-api";
import { askToPayCash, withdrawCashAsk } from "@/lib/app-membership";

/** A refusal from lib/app-membership.ts as the API's error. */
const answer = <T,>(r: T | { ok: false; status: number; code: string }) => (typeof r === "object" && r !== null && "ok" in r && r.ok === false ? fail(r.status, r.code) : (r as T));

// Paying in cash: ask to join or renew paying the club in cash (POST), or
// withdraw that ask while it is pending (DELETE). Nothing is booked until an
// owner or admin confirms the cash was received (lib/membership-cash).
const ask = appRoute("membership.cash", async ({ player, club, body }) => answer(await askToPayCash(player, club, body)));
const withdraw = appRoute("membership.cashWithdraw", async ({ player, club }) => answer(await withdrawCashAsk(player, club)));

export const POST = ask.handle;
export const DELETE = withdraw.handle;
export const OPTIONS = ask.preflight;
