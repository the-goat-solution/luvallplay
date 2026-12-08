// The `ladder.*` endpoints of the players' app API: the pairs ladder and
// challenge matches (build sheet item 2.8, module `polls`, whose recorded
// results the challenge games are played through). Two members register as a
// pair (the partner answers), a pair challenges a pair up to three places above
// it, the challenged pair accepts or declines (or lets it lapse after seven
// days), and the accepted challenge becomes a game whose result is entered and
// validated by the `results.*` endpoints. Club endpoints: with the module off
// for the club they answer 404 module_off.
//
// Only active members of the club read or use its ladder (403 not_member).
// Every change answers with the ladder as it stands (`ladder.get`'s shape).
// Refusals: 400 with the rule's code (same_player, bad_player, name_invalid,
// not_above, too_far); 403 not_member / forbidden / suspended; 404 not_found;
// 409 already_paired / partner_paired / partner_not_member / blocked / ladder_full
// / no_pair / not_active / busy / defender_busy / cooldown / not_pending /
// too_late / players_invalid / paused / defender_paused / defender_resting. A holiday
// pause (`ladder.pause`: `days` 1 to 21, twice in 12 months; `days` 0 ends it early) is refused with 400 bad_request (days outside 0 to 21), or 409 already_paused / has_accepted / limit /
// confirm_cancel (pending challenges would be cancelled: send `confirmCancel`).
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

export const ladderEndpoints = defineEndpoints("ladder", {
  "ladder.get": {
    method: "GET", path: "/clubs/{club}/ladder", auth: "session", scope: "club", module: "polls",
    params: S.clubParams, response: S.ladderGetResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "ladder.partners": {
    method: "GET", path: "/clubs/{club}/ladder/partners", auth: "session", scope: "club", module: "polls",
    params: S.clubParams, query: S.ladderPartnersQuery, response: S.ladderPartnersResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "ladder.pairCreate": {
    method: "POST", path: "/clubs/{club}/ladder/pairs", auth: "session", scope: "club", module: "polls",
    params: S.clubParams, body: S.ladderPairCreateRequest, response: S.ladderChangeResponse,
    rateLimit: { limit: 10, windowMs: 10 * MIN },
  },
  "ladder.pairAnswer": {
    method: "POST", path: "/clubs/{club}/ladder/pairs/{id}/answer", auth: "session", scope: "club", module: "polls",
    params: S.ladderPairParams, body: S.ladderAnswerRequest, response: S.ladderChangeResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
  "ladder.pairLeave": {
    method: "POST", path: "/clubs/{club}/ladder/pairs/{id}/leave", auth: "session", scope: "club", module: "polls",
    params: S.ladderPairParams, body: S.emptyRequest, response: S.ladderChangeResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
  "ladder.pause": {
    method: "POST", path: "/clubs/{club}/ladder/pairs/{id}/break", auth: "session", scope: "club", module: "polls",
    params: S.ladderPairParams, body: S.ladderPauseRequest, response: S.ladderChangeResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
  "ladder.challengeCreate": {
    method: "POST", path: "/clubs/{club}/ladder/challenges", auth: "session", scope: "club", module: "polls",
    params: S.clubParams, body: S.ladderChallengeCreateRequest, response: S.ladderChangeResponse,
    rateLimit: { limit: 10, windowMs: 10 * MIN },
  },
  "ladder.challengeAnswer": {
    method: "POST", path: "/clubs/{club}/ladder/challenges/{id}/answer", auth: "session", scope: "club", module: "polls",
    params: S.ladderChallengeParams, body: S.ladderAnswerRequest, response: S.ladderChangeResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
  "ladder.challengeCancel": {
    method: "POST", path: "/clubs/{club}/ladder/challenges/{id}/cancel", auth: "session", scope: "club", module: "polls",
    params: S.ladderChallengeParams, body: S.emptyRequest, response: S.ladderChangeResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
});
