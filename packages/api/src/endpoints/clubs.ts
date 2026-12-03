// Clubs: the `clubs.*` endpoints of the players' app API.
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

export const clubsEndpoints = defineEndpoints("clubs", {
  "clubs.list": {
    method: "GET", path: "/clubs", auth: "session", scope: "account",
    response: S.clubsResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  // A static path: keep it clear of any /clubs/{club} route.
  "clubs.directory": {
    method: "GET", path: "/clubs/directory", auth: "session", scope: "account",
    query: S.directoryQuery, response: S.directoryResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "clubs.config": {
    method: "GET", path: "/clubs/{club}/config", auth: "public", scope: "club",
    params: S.clubParams, response: S.clubConfigResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  // Joining (build sheet item 1.2). The person asking: where they stand
  // (GET), join or ask to join (POST: 403 invite_only, request_only,
  // blocked; 409 already_member, already_pending; 429 too_soon after a
  // decline), or withdraw their own open request (DELETE: 404 no_request).
  // Owners and admins only (403 forbidden): the open requests, a decision
  // (404 not_found, 409 decided), and the level and the invite link.
  "clubs.joinState": {
    method: "GET", path: "/clubs/{club}/join", auth: "session", scope: "club",
    params: S.clubParams, query: S.clubJoinStateQuery, response: S.clubJoinStateResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "clubs.join": {
    method: "POST", path: "/clubs/{club}/join", auth: "session", scope: "club",
    params: S.clubParams, body: S.clubJoinRequest, response: S.clubJoinStateResponse,
    rateLimit: { limit: 10, windowMs: 10 * MIN },
  },
  "clubs.joinWithdraw": {
    method: "DELETE", path: "/clubs/{club}/join", auth: "session", scope: "club",
    params: S.clubParams, response: S.clubJoinStateResponse,
    rateLimit: { limit: 10, windowMs: 10 * MIN },
  },
  "clubs.joinRequests": {
    method: "GET", path: "/clubs/{club}/join/requests", auth: "session", scope: "club",
    params: S.clubParams, response: S.clubJoinAdminResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "clubs.joinDecide": {
    method: "POST", path: "/clubs/{club}/join/requests/{id}", auth: "session", scope: "club",
    params: S.clubJoinRequestParams, body: S.clubJoinDecideRequest, response: S.clubJoinAdminResponse,
    rateLimit: { limit: 60, windowMs: 10 * MIN },
  },
  "clubs.joinSettings": {
    method: "POST", path: "/clubs/{club}/join/settings", auth: "session", scope: "club",
    params: S.clubParams, body: S.clubJoinSettingsRequest, response: S.clubJoinAdminResponse,
    rateLimit: { limit: 20, windowMs: 10 * MIN },
  },
});
