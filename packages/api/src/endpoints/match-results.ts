// The `results.*` endpoints of the players' app API: score capture and
// validation (build sheet item 1.5, module `polls`). A player of an open match
// types the games' scores; the server checks every one against the sport's
// scoring rules and saves only a possible score. With the club's default it is
// `validated` at once and the other side can still dispute it; where the club
// asks for the other side's word it waits (`entered`) until they confirm. A
// dispute leaves it unvalidated for a club admin. Only validated results
// will move ratings. Club endpoints: with the module off for the club they
// answer 404 module_off.
//
// Only the players of a game and the club's admins see its result (404
// not_found for anyone else). Opening it (GET) never changes it.
//
// Entering: 400 with the rule's code (bad_score: a score or the games together
// are impossible, the message names the games; rules_invalid; partner_required,
// partner_invalid, players_invalid, no_rules); 403 not_member / forbidden (not
// in the game) / suspended; 409 not_started, cancelled, exists (the game
// already has a result that isn't void). Confirming and disputing: only the
// other side (409 wrong_side); 409 disputed, void. Withdrawing: only whoever
// entered it, only while it waits (409 already_validated, disputed). Resolving:
// club admins only (403 forbidden); validate as typed, or void.
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

export const resultsEndpoints = defineEndpoints("results", {
  "results.forMatch": {
    method: "GET", path: "/clubs/{club}/open-matches/{id}/result", auth: "session", scope: "club", module: "polls",
    params: S.openMatchParams, response: S.resultForMatchResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "results.create": {
    method: "POST", path: "/clubs/{club}/open-matches/{id}/result", auth: "session", scope: "club", module: "polls",
    params: S.openMatchParams, body: S.resultCreateRequest, response: S.matchResultResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
  "results.confirm": {
    method: "POST", path: "/clubs/{club}/results/{id}/confirm", auth: "session", scope: "club", module: "polls",
    params: S.resultParams, body: S.emptyRequest, response: S.matchResultResponse,
    rateLimit: { limit: 30, windowMs: 10 * MIN },
  },
  "results.dispute": {
    method: "POST", path: "/clubs/{club}/results/{id}/dispute", auth: "session", scope: "club", module: "polls",
    params: S.resultParams, body: S.resultDisputeRequest, response: S.matchResultResponse,
    rateLimit: { limit: 30, windowMs: 10 * MIN },
  },
  "results.withdraw": {
    method: "POST", path: "/clubs/{club}/results/{id}/withdraw", auth: "session", scope: "club", module: "polls",
    params: S.resultParams, body: S.emptyRequest, response: S.matchResultResponse,
    rateLimit: { limit: 30, windowMs: 10 * MIN },
  },
  "results.resolve": {
    method: "POST", path: "/clubs/{club}/results/{id}/resolve", auth: "session", scope: "club", module: "polls",
    params: S.resultParams, body: S.resultResolveRequest, response: S.matchResultResponse,
    rateLimit: { limit: 30, windowMs: 10 * MIN },
  },
});
