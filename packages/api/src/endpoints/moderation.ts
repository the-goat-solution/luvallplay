// The `moderation.*` endpoints of the players' app API (Social plan, Task 5):
// reporting and blocking, shared by Social and the Marketplace.
//
// Account endpoints with no module of their own: the access check
// (lib/social/app-social.ts, `moderationGate`) asks for Social or the
// Marketplace, after the session and before anything sent is read or
// counted, so with both off every one answers 404 module_off. A suspension
// doesn't close them. Every limit fails closed. Nothing here says whether
// something the person can't see exists: 404 not_found, as for an id nobody has.
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

const write = (limit: number, windowMs: number) => ({ limit, windowMs, failClosed: true });

export const moderationEndpoints = defineEndpoints("moderation", {
  // 201 for a new report and for a repeat of the person's own open one.
  "moderation.report": {
    method: "POST", path: "/moderation/reports", auth: "session", scope: "account",
    body: S.reportRequest, response: S.okResponse,
    rateLimit: write(20, 60 * MIN),
  },
  // A club's admin (for their club's posts, with its review queue open) or a Luvallplay moderator takes down someone
  // else's post or comment (C7): their report, hidden at once through the review queue. 201 when done.
  "moderation.remove": {
    method: "POST", path: "/moderation/removals", auth: "session", scope: "account",
    body: S.moderationRemoveRequest, response: S.okResponse,
    rateLimit: write(30, 10 * MIN),
  },
  // The people this person has blocked, newest first, each by the identity they can see
  // (a Marketplace id and name for someone without Social, or a block made from the Marketplace).
  "moderation.blocks": {
    method: "GET", path: "/moderation/blocks", auth: "session", scope: "account",
    response: S.blocksResponse,
    // A read, asked each time Settings opens for someone with Social: a page-load budget, not the writes' 30 a 10 minutes.
    rateLimit: { limit: 120, windowMs: MIN },
  },
  // Blocking by public id (a Social or a Marketplace one) works both ways and ends any follow between the two.
  // Refusal: 404 not_found.
  "moderation.block": {
    method: "PUT", path: "/moderation/blocks/{id}", auth: "session", scope: "account",
    params: S.blockParams, response: S.okResponse,
    rateLimit: write(30, 10 * MIN),
  },
  // By either kind of public id. Always answers ok, whether or not there was a block.
  "moderation.unblock": {
    method: "DELETE", path: "/moderation/blocks/{id}", auth: "session", scope: "account",
    params: S.blockParams, response: S.okResponse,
    rateLimit: write(30, 10 * MIN),
  },
});
