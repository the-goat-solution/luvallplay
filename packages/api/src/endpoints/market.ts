// The `market.*` endpoints of the players' app API (Marketplace plan, Task 4).
//
// Account endpoints, not a club's: a person's Marketplace spans their clubs.
// Whether the Marketplace is there at all is asked first, after the session
// and before anything sent is read or counted (lib/marketplace/app-market.ts):
// 404 module_off for someone without it, 403 suspended for someone suspended
// (market.me answers them with access "suspended"). Every write's limit holds
// across server instances and refuses when the shared count can't be read
// (failClosed). Anything the person can't see is 404 not_found, exactly as an
// id nobody has. Reports and blocks are the shared `moderation.*` endpoints
// (target types listing, question, answer, trade_rating).
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

const write = (limit: number, windowMs: number) => ({ limit, windowMs, failClosed: true });
const HOUR = 60 * MIN;

export const marketEndpoints = defineEndpoints("market", {
  "market.me": {
    method: "GET", path: "/market/me", auth: "session", scope: "account",
    response: S.marketMeResponse,
    // Asked on every page load where a club has the Marketplace (Home's card), as social.me is: the same budget.
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "market.join": {
    method: "POST", path: "/market/me", auth: "session", scope: "account",
    body: S.marketJoinRequest, response: S.marketJoinResponse,
    rateLimit: write(5, 10 * MIN),
  },
  // Home's card asks for the newest few on every load: a page-load budget.
  "market.browse": {
    method: "GET", path: "/market/listings", auth: "session", scope: "account",
    query: S.marketBrowseQuery, response: S.marketBrowseResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "market.create": {
    method: "POST", path: "/market/listings", auth: "session", scope: "account",
    body: S.marketCreateRequest, response: S.marketListingResponse,
    rateLimit: write(10, HOUR),
  },
  "market.listing": {
    method: "GET", path: "/market/listings/{id}", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.marketListingResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "market.update": {
    method: "PATCH", path: "/market/listings/{id}", auth: "session", scope: "account",
    params: S.marketIdParams, body: S.marketUpdateRequest, response: S.marketListingResponse,
    rateLimit: write(60, MIN),
  },
  // Taking one's own listing down. Refusal: 404 not_found.
  "market.remove": {
    method: "DELETE", path: "/market/listings/{id}", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.okResponse,
    rateLimit: write(60, MIN),
  },
  // Another 30 days, up to three times. Refusals: 404 not_found; 409 renewals_used, too_many_active.
  "market.renew": {
    method: "POST", path: "/market/listings/{id}/renew", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.marketListingResponse,
    rateLimit: write(60, MIN),
  },
  // Refusal: 404 not_found.
  "market.sold": {
    method: "POST", path: "/market/listings/{id}/sold", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.marketSoldResponse,
    rateLimit: write(60, MIN),
  },
  "market.mine": {
    method: "GET", path: "/market/mine", auth: "session", scope: "account",
    response: S.marketMineResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "market.questions": {
    method: "GET", path: "/market/listings/{id}/questions", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.marketQuestionsResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  // A public question on someone else's listing. Refusals: 400 required, too_long, not_allowed,
  // 400 own_listing (the person's own listing); 400 club_listing (a club's own listing takes no questions: ask the
  // club in its inbox); 403 not_member; 404 not_found; 429 rate_limited.
  "market.ask": {
    method: "POST", path: "/market/listings/{id}/questions", auth: "session", scope: "account",
    params: S.marketIdParams, body: S.marketTextRequest, response: S.marketQuestionResponse,
    rateLimit: write(20, 24 * HOUR),
  },
  "market.answer": {
    method: "PUT", path: "/market/questions/{id}/answer", auth: "session", scope: "account",
    params: S.marketIdParams, body: S.marketTextRequest, response: S.marketQuestionResponse,
    rateLimit: write(60, MIN),
  },
  // The buyer's two (commit, withdraw) share one count; so do the seller's three (confirm, decline, release).
  // Refusals: 400 consent_required, 400 own_listing (the person's own listing); 403 not_member;
  // 404 not_found; 409 not_active, terms_changed, already, too_many_open.
  "market.commit": {
    method: "POST", path: "/market/listings/{id}/commitments", auth: "session", scope: "account",
    params: S.marketIdParams, body: S.marketCommitRequest, response: S.marketCommitResponse,
    rateLimit: write(20, 10 * MIN),
  },
  // The buyer takes back their own commitment. Refusal: 404 not_found.
  "market.withdraw": {
    method: "DELETE", path: "/market/commitments/{id}", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.okResponse,
    rateLimit: write(20, 10 * MIN),
  },
  // Refusals: 404 not_found; 409 taken, terms_changed.
  "market.confirm": {
    method: "POST", path: "/market/commitments/{id}/confirm", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.okResponse,
    rateLimit: write(20, 10 * MIN),
  },
  "market.decline": {
    method: "POST", path: "/market/commitments/{id}/decline", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.okResponse,
    rateLimit: write(20, 10 * MIN),
  },
  // The seller lets go of the confirmed buyer: the listing is active again.
  "market.release": {
    method: "POST", path: "/market/listings/{id}/release", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.okResponse,
    rateLimit: write(20, 10 * MIN),
  },
  "market.contact": {
    method: "POST", path: "/market/listings/{id}/contact", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.marketContactResponse,
    rateLimit: write(20, HOUR),
  },
  // Read on every page load that shows the bell: a page-load budget.
  "market.notices": {
    method: "GET", path: "/market/notices", auth: "session", scope: "account",
    response: S.marketNoticesResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "market.noticeRead": {
    method: "PUT", path: "/market/notices/{id}/read", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.okResponse,
    rateLimit: write(60, MIN),
  },
  // A listing's photo: the store's upload handshake (only into market-photos/<you>/, at most 20 a day), then
  // registering the one file, which runs the image check. Refusals: 400 invalid; 403 not_member; 409
  // duplicate; 429 rate_limited; 503 not_configured.
  "market.photoUpload": {
    method: "POST", path: "/market/clubs/{clubId}/photos/upload", auth: "session", scope: "account",
    params: S.marketPhotoParams, body: S.marketPhotoUploadRequest, response: S.marketPhotoUploadResponse,
    rateLimit: write(60, 10 * MIN),
  },
  "market.photoAdd": {
    method: "POST", path: "/market/clubs/{clubId}/photos", auth: "session", scope: "account",
    params: S.marketPhotoParams, body: S.marketPhotoAddRequest, response: S.marketPhotoAddResponse,
    rateLimit: write(30, 10 * MIN),
  },
  // ── Trades and trade ratings (Marketplace v2; docs/design/marketplace-v2-backend/API.md) ──
  // The person's own trades (they sold, or it was sold to them), with what each lets them do now.
  "market.trades": {
    method: "GET", path: "/market/trades", auth: "session", scope: "account",
    response: S.marketTradesResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  // Refusal: 404 not_found (not the person's own trade).
  "market.trade": {
    method: "GET", path: "/market/trades/{id}", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.marketTradeResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  // The buyer: "I received it". The trade is complete and both may rate. Again changes nothing.
  // Refusals: 403 forbidden (the seller); 404 not_found; 409 not_open.
  "market.tradeConfirm": {
    method: "POST", path: "/market/trades/{id}/confirm", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.marketTradeResponse,
    rateLimit: write(20, 10 * MIN),
  },
  // The buyer: "it didn't happen". Nobody rates; they may still confirm for 30 days after the sale.
  // Refusals: 403 forbidden (the seller); 404 not_found; 409 not_open (complete or cancelled already).
  "market.tradeDispute": {
    method: "POST", path: "/market/trades/{id}/dispute", auth: "session", scope: "account",
    params: S.marketIdParams, response: S.marketTradeResponse,
    rateLimit: write(20, 10 * MIN),
  },
  // Rate the other person, once. The same rating sent again is answered as the first time.
  "market.tradeRate": {
    method: "POST", path: "/market/trades/{id}/rating", auth: "session", scope: "account",
    params: S.marketIdParams, body: S.marketRatingRequest, response: S.marketTradeResponse,
    rateLimit: write(20, 10 * MIN),
  },
  // Change one's own rating: for 24 hours, and only while the other person hasn't rated.
  "market.tradeRateEdit": {
    method: "PATCH", path: "/market/trades/{id}/rating", auth: "session", scope: "account",
    params: S.marketIdParams, body: S.marketRatingRequest, response: S.marketTradeResponse,
    rateLimit: write(20, 10 * MIN),
  },
  // A member's public profile, and their published ratings. Refusal: 404 not_found.
  "market.member": {
    method: "GET", path: "/market/members/{publicId}", auth: "session", scope: "account",
    params: S.marketMemberParams, response: S.marketMemberResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "market.memberRatings": {
    method: "GET", path: "/market/members/{publicId}/ratings", auth: "session", scope: "account",
    params: S.marketMemberParams, query: S.marketMemberRatingsQuery, response: S.marketMemberRatingsResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  // "My profile": the person's own listings in groups, and their reputation.
  "market.profile": {
    method: "GET", path: "/market/profile", auth: "session", scope: "account",
    response: S.marketProfileResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
});
