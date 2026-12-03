import { appRoute } from "@/lib/app-api";
import { pollsVote } from "@/lib/app-polls";

// A member's answers (PUT: each replaces their answer for that time; the same answers again change nothing).
const route = appRoute("polls.vote", async ({ player, club, params, body }) => pollsVote(player, club, params.id, body));

export const PUT = route.handle;
export const OPTIONS = route.preflight;
