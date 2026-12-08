// The `openMatches.*` endpoints of the players' app API: open matches (build
// sheet item 1.6, module `polls`). A game that needs more players is posted by
// a member and listed for the club's members until it is full, cancelled or
// has begun. Club endpoints: with the module off for the club they answer 404
// module_off.
//
// Only active members of the club see its open matches (403 not_member for
// anyone else); a game by someone blocked either way is 404 not_found, as is
// one that doesn't exist or is another club's. Opening a game (GET) never joins
// it: joining is the POST, one tap on the game's page.
//
// Posting: 400 with the rule's code (starts_invalid, starts_in_past,
// starts_too_far, slots_invalid, place_too_long, note_too_long, not_allowed
// (the word filter), level_invalid, discipline_invalid); 403 suspended for someone suspended from Community; 409
// too_many at three open games each. Joining: 409 already_in, full (someone
// took the last slot first; nothing changed), started, cancelled; 403
// suspended. Leaving: 409 not_in, poster (the poster cancels instead),
// started, cancelled. Cancelling: only the poster (403 forbidden); cancelling
// again changes nothing; 409 started once the game's time has come.
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

export const openMatchesEndpoints = defineEndpoints("openMatches", {
  "openMatches.list": {
    method: "GET", path: "/clubs/{club}/open-matches", auth: "session", scope: "club", module: "polls",
    params: S.clubParams, response: S.openMatchesResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "openMatches.create": {
    method: "POST", path: "/clubs/{club}/open-matches", auth: "session", scope: "club", module: "polls",
    params: S.clubParams, body: S.openMatchCreateRequest, response: S.openMatchResponse,
    rateLimit: { limit: 10, windowMs: 10 * MIN },
  },
  "openMatches.get": {
    method: "GET", path: "/clubs/{club}/open-matches/{id}", auth: "session", scope: "club", module: "polls",
    params: S.openMatchParams, response: S.openMatchResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "openMatches.join": {
    method: "POST", path: "/clubs/{club}/open-matches/{id}/join", auth: "session", scope: "club", module: "polls",
    params: S.openMatchParams, body: S.emptyRequest, response: S.openMatchResponse,
    rateLimit: { limit: 30, windowMs: 10 * MIN },
  },
  "openMatches.leave": {
    method: "POST", path: "/clubs/{club}/open-matches/{id}/leave", auth: "session", scope: "club", module: "polls",
    params: S.openMatchParams, body: S.emptyRequest, response: S.openMatchResponse,
    rateLimit: { limit: 30, windowMs: 10 * MIN },
  },
  "openMatches.cancel": {
    method: "POST", path: "/clubs/{club}/open-matches/{id}/cancel", auth: "session", scope: "club", module: "polls",
    params: S.openMatchParams, body: S.emptyRequest, response: S.openMatchResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
});
