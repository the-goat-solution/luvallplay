import { appRoute, fail } from "@/lib/app-api";
import { decideCashAsk } from "@/lib/app-membership";

/** A refusal from lib/app-membership.ts as the API's error. */
const answer = <T,>(r: T | { ok: false; status: number; code: string }) => (typeof r === "object" && r !== null && "ok" in r && r.ok === false ? fail(r.status, r.code) : (r as T));

// Owners and admins: the cash was received (the membership is made) or it wasn't (rejected).
const route = appRoute("membership.cashDecide", async ({ player, club, params, body }) => answer(await decideCashAsk(player, club, params.id, body)));

export const POST = route.handle;
export const OPTIONS = route.preflight;
