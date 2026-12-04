// The `rotation.*` endpoints of the players' app API: rotating-partner social
// nights (build sheet item 2.3, module `round-robin`). A night is set up, run
// and scored by a club admin in the admin console; players only read it here:
// the live leaderboard, their own next match and the rounds so far. Club
// endpoints: with the module off for the club they answer 404 module_off.
//
// Only active members of the club see its nights (403 not_member for anyone
// else). A night still being set up (a draft) or cancelled is 404 not_found,
// as is one that doesn't exist or is another club's. Rounds that have not
// started are never listed: players see a round when it starts, which is also
// when they are told. Social results never move ratings.
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

export const rotationEndpoints = defineEndpoints("rotation", {
  "rotation.list": {
    method: "GET", path: "/clubs/{club}/rotation", auth: "session", scope: "club", module: "round-robin",
    params: S.clubParams, response: S.rotationListResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "rotation.get": {
    method: "GET", path: "/clubs/{club}/rotation/{id}", auth: "session", scope: "club", module: "round-robin",
    params: S.rotationParams, response: S.rotationGetResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
});
