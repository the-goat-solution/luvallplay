// The `ratings.*` endpoints of the players' app API: skill ratings (build
// sheet item 2.1, module `ratings`, design
// docs/plans/build-sheet/2.1-rating-persistence-design.md §5). Read only: a
// rating moves only when a verified result counts, through the job
// (apps/web/lib/ratings), never through a request. Club endpoints: with the
// module off for the club they answer 404 module_off.
//
// Only active members of the club use them (403 not_member). The board lists
// the club's active members who show on leaderboards; your own rating and
// history are yours only; another member's rating is 404 not_found unless they
// show on this club's board.
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

export const ratingsEndpoints = defineEndpoints("ratings", {
  "ratings.board": {
    method: "GET", path: "/clubs/{club}/ratings", auth: "session", scope: "club", module: "ratings",
    params: S.clubParams, query: S.ratingsBoardQuery, response: S.ratingsBoardResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "ratings.me": {
    method: "GET", path: "/clubs/{club}/ratings/me", auth: "session", scope: "club", module: "ratings",
    params: S.clubParams, query: S.ratingsSportQuery, response: S.ratingsMeResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "ratings.history": {
    method: "GET", path: "/clubs/{club}/ratings/me/history", auth: "session", scope: "club", module: "ratings",
    params: S.clubParams, query: S.ratingsHistoryQuery, response: S.ratingsHistoryResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "ratings.player": {
    method: "GET", path: "/clubs/{club}/players/{id}/rating", auth: "session", scope: "club", module: "ratings",
    params: S.ratingsPlayerParams, query: S.ratingsSportQuery, response: S.ratingsPlayerResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
});
