// The `polls.*` endpoints of the players' app API: availability polls (build
// sheet item 1.3, module `polls`). Club endpoints: with the module off for
// the club they answer 404 module_off.
//
// Only active members of the club see its polls (403 not_member for anyone
// else). Making and closing a poll needs a club owner or admin (403
// forbidden). A poll that doesn't exist, or another club's, is 404
// not_found. Refusals of a new poll are 400 with the rule's code
// (title_required, too_few_options, option_in_past, closes_after_options, …;
// packages/core/src/polls). Answers on a closed poll, or for a time that has
// begun, are 409 poll_closed / option_started; the vote is a PUT: sending the
// same answers again changes nothing.
//
// Lineups (item 1.4): one per poll, built by a club admin from a closed poll
// (409 poll_open otherwise) for one of its times (400 unknown_option), with
// courts 1-20 and players per court 1-8 (400 courts_invalid /
// per_court_invalid). Building again is allowed while it is a draft (409
// published after). A member sees it once published (lineup null before),
// leaves it themselves and joins late; an admin takes anyone off. Nobody
// changes it once its time has begun (409 started). 404 no_lineup when there
// is none; 409 not_published, already_in, already_out; 404 not_in_lineup;
// 409 conflict when it kept changing underneath (try again).
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

export const pollsEndpoints = defineEndpoints("polls", {
  "polls.list": {
    method: "GET", path: "/clubs/{club}/polls", auth: "session", scope: "club", module: "polls",
    params: S.clubParams, response: S.pollsResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "polls.create": {
    method: "POST", path: "/clubs/{club}/polls", auth: "session", scope: "club", module: "polls",
    params: S.clubParams, body: S.pollCreateRequest, response: S.pollResponse,
    rateLimit: { limit: 10, windowMs: 10 * MIN },
  },
  "polls.get": {
    method: "GET", path: "/clubs/{club}/polls/{id}", auth: "session", scope: "club", module: "polls",
    params: S.pollParams, response: S.pollResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "polls.vote": {
    method: "PUT", path: "/clubs/{club}/polls/{id}/vote", auth: "session", scope: "club", module: "polls",
    params: S.pollParams, body: S.pollVoteRequest, response: S.pollResponse,
    rateLimit: { limit: 60, windowMs: 10 * MIN },
  },
  "polls.close": {
    method: "POST", path: "/clubs/{club}/polls/{id}/close", auth: "session", scope: "club", module: "polls",
    params: S.pollParams, body: S.emptyRequest, response: S.pollResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
  "polls.lineup": {
    method: "GET", path: "/clubs/{club}/polls/{id}/lineup", auth: "session", scope: "club", module: "polls",
    params: S.pollParams, response: S.pollLineupResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "polls.lineupBuild": {
    method: "PUT", path: "/clubs/{club}/polls/{id}/lineup", auth: "session", scope: "club", module: "polls",
    params: S.pollParams, body: S.pollLineupBuildRequest, response: S.pollLineupResponse,
    rateLimit: { limit: 30, windowMs: 10 * MIN },
  },
  "polls.lineupPublish": {
    method: "POST", path: "/clubs/{club}/polls/{id}/lineup/publish", auth: "session", scope: "club", module: "polls",
    params: S.pollParams, body: S.emptyRequest, response: S.pollLineupResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
  "polls.lineupWithdraw": {
    method: "POST", path: "/clubs/{club}/polls/{id}/lineup/withdraw", auth: "session", scope: "club", module: "polls",
    params: S.pollParams, body: S.pollLineupWithdrawRequest, response: S.pollLineupResponse,
    rateLimit: { limit: 60, windowMs: 10 * MIN },
  },
  "polls.lineupJoin": {
    method: "POST", path: "/clubs/{club}/polls/{id}/lineup/join", auth: "session", scope: "club", module: "polls",
    params: S.pollParams, body: S.emptyRequest, response: S.pollLineupResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
});
