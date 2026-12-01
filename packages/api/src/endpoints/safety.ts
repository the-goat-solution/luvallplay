// The `safety.*` endpoints of the players' app API (store launch U7, Apple
// guideline 1.2): report and block wherever another player's words or
// pictures appear outside Social. An Arena note, a pair's name, a player's
// photo, a Gallery photo.
//
// Club endpoints with no module of their own: every member of the club can
// report and block, Social or not (Social's are `moderation.*`, behind
// Social's access check). The reports go to the same queues as Social's.
// Nothing here says whether something the person can't see exists: 404
// not_found, as for an id nobody has. Every write's limit fails closed.
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

const write = (limit: number, windowMs: number) => ({ limit, windowMs, failClosed: true });

export const safetyEndpoints = defineEndpoints("safety", {
  // 201 for a new report and for a repeat of the person's own open one.
  "safety.report": {
    method: "POST", path: "/clubs/{club}/reports", auth: "session", scope: "club",
    params: S.clubParams, body: S.clubReportRequest, response: S.okResponse,
    rateLimit: write(20, 60 * MIN),
  },
  // The players this person blocked in the club, newest first.
  "safety.blocks": {
    method: "GET", path: "/clubs/{club}/blocks", auth: "session", scope: "club",
    params: S.clubParams, response: S.clubBlocksResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  // One way and quiet: their notes, pair name and photo are hidden from this person in the club. Refusal: 404 not_found.
  "safety.block": {
    method: "PUT", path: "/clubs/{club}/blocks/{id}", auth: "session", scope: "club",
    params: S.clubBlockParams, response: S.okResponse,
    rateLimit: write(30, 10 * MIN),
  },
  // Always answers ok, whether or not there was a block.
  "safety.unblock": {
    method: "DELETE", path: "/clubs/{club}/blocks/{id}", auth: "session", scope: "club",
    params: S.clubBlockParams, response: S.okResponse,
    rateLimit: write(30, 10 * MIN),
  },
});
