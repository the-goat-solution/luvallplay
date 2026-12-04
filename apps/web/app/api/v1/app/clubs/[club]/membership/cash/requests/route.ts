import { appRoute, fail } from "@/lib/app-api";
import { cashAsksFor } from "@/lib/app-membership";

/** A refusal from lib/app-membership.ts as the API's error. */
const answer = <T,>(r: T | { ok: false; status: number; code: string }) => (typeof r === "object" && r !== null && "ok" in r && r.ok === false ? fail(r.status, r.code) : (r as T));

// Owners and admins: the asks to pay a membership in cash that wait for the cash.
const route = appRoute("membership.cashRequests", async ({ player, club }) => answer(await cashAsksFor(player, club)));

export const GET = route.handle;
export const OPTIONS = route.preflight;
