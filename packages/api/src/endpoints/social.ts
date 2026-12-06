// The `social.*` endpoints of the players' app API (Social plan, Task 5).
//
// Account endpoints, not a club's: a person's Social spans their clubs.
// Whether Social is there at all is asked first, after the session and
// before anything sent is read or counted (lib/social/app-social.ts):
// 404 module_off for someone without it, 403 suspended for someone
// suspended (social.me answers them with access "suspended"). Every write's
// limit holds across server instances and refuses when the shared count
// can't be read (failClosed). Anything the person can't see is 404
// not_found, exactly as an id nobody has.
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

const write = (limit: number, windowMs: number) => ({ limit, windowMs, failClosed: true });

export const socialEndpoints = defineEndpoints("social", {
  "social.me": {
    method: "GET", path: "/social/me", auth: "session", scope: "account",
    response: S.socialMeResponse,
    // Asked on every page load where a club has Social (Arena, Settings, Home's card), as me.home is: the same budget.
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "social.join": {
    method: "POST", path: "/social/me", auth: "session", scope: "account",
    body: S.socialJoinRequest, response: S.socialProfileResponse,
    rateLimit: write(5, 10 * MIN),
  },
  "social.updateProfile": {
    method: "PATCH", path: "/social/me", auth: "session", scope: "account",
    body: S.socialUpdateRequest, response: S.socialProfileResponse,
    rateLimit: write(20, 10 * MIN),
  },
  "social.profile": {
    method: "GET", path: "/social/people/{id}", auth: "session", scope: "account",
    params: S.socialPersonParams, response: S.socialPersonResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  // One person's posts, newest first, paged as the feed is.
  "social.personPosts": {
    method: "GET", path: "/social/people/{id}/posts", auth: "session", scope: "account",
    params: S.socialPersonParams, query: S.socialPageQuery, response: S.socialFeedResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  // Refusals: 400 self; 404 not_found; 409 not_joined. Unfollowing always answers ok.
  "social.follow": {
    method: "PUT", path: "/social/people/{id}/follow", auth: "session", scope: "account",
    params: S.socialPersonParams, response: S.okResponse,
    rateLimit: write(60, 10 * MIN),
  },
  "social.unfollow": {
    method: "DELETE", path: "/social/people/{id}/follow", auth: "session", scope: "account",
    params: S.socialPersonParams, response: S.okResponse,
    rateLimit: write(60, 10 * MIN),
  },
  "social.feed": {
    method: "GET", path: "/social/feed", auth: "session", scope: "account",
    query: S.socialFeedQuery, response: S.socialFeedResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "social.post": {
    method: "POST", path: "/social/posts", auth: "session", scope: "account",
    body: S.socialPostRequest, response: S.socialCreatedPostResponse,
    rateLimit: write(10, 10 * MIN),
  },
  // One post, for its own page (a link to one post): 404 not_found for one the person can't see.
  "social.getPost": {
    method: "GET", path: "/social/posts/{id}", auth: "session", scope: "account",
    params: S.socialPostParams, response: S.socialOnePostResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  // Edit the person's OWN post (C6): the words only; the same checks as a new post. 404 not_found for anyone else's.
  "social.editPost": {
    method: "PATCH", path: "/social/posts/{id}", auth: "session", scope: "account",
    params: S.socialPostParams, body: S.socialEditPostRequest, response: S.socialOnePostResponse,
    rateLimit: write(20, 10 * MIN),
  },
  "social.deletePost": {
    method: "DELETE", path: "/social/posts/{id}", auth: "session", scope: "account",
    params: S.socialPostParams, response: S.okResponse,
    rateLimit: write(10, 10 * MIN),
  },
  "social.comments": {
    method: "GET", path: "/social/posts/{id}/comments", auth: "session", scope: "account",
    params: S.socialPostParams, response: S.socialCommentsResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "social.comment": {
    method: "POST", path: "/social/posts/{id}/comments", auth: "session", scope: "account",
    params: S.socialPostParams, body: S.socialCommentRequest, response: S.socialCommentResponse,
    rateLimit: write(20, 10 * MIN),
  },
  // Edit the person's OWN comment or reply (C6): the words only; the same checks as a new comment.
  "social.editComment": {
    method: "PATCH", path: "/social/comments/{id}", auth: "session", scope: "account",
    params: S.socialPostParams, body: S.socialEditCommentRequest, response: S.socialCommentResponse,
    rateLimit: write(30, 10 * MIN),
  },
  "social.deleteComment": {
    method: "DELETE", path: "/social/comments/{id}", auth: "session", scope: "account",
    params: S.socialPostParams, response: S.okResponse,
    rateLimit: write(20, 10 * MIN),
  },
  // Who reacted to a post (the list behind the line under it), each with their reaction type.
  "social.kudosList": {
    method: "GET", path: "/social/posts/{id}/kudos", auth: "session", scope: "account",
    params: S.socialPostParams, response: S.socialKudosListResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  // A reaction on a post (kudos, or another type: C8a): given or changed (PUT, `reaction` optional) or taken back
  // (DELETE); twice is the same as once. Only a new reaction tells the post's author; a change of type never does.
  // Refusals: 400 bad_reaction (a type this server doesn't know).
  "social.kudos": {
    method: "PUT", path: "/social/posts/{id}/kudos", auth: "session", scope: "account",
    params: S.socialPostParams, body: S.socialKudosRequest, response: S.socialKudosResponse,
    rateLimit: write(120, 10 * MIN),
  },
  "social.unkudos": {
    method: "DELETE", path: "/social/posts/{id}/kudos", auth: "session", scope: "account",
    params: S.socialPostParams, response: S.socialKudosResponse,
    rateLimit: write(120, 10 * MIN),
  },
  // Tags (build sheet C4). The "@" box: people the person may tag, at most 8, by public id and display name; a
  // lookup, so its own tighter budget than a read of the feed. Refusals: 400 bad_request (no place given, or both).
  "social.tagSearch": {
    method: "GET", path: "/social/tags/search", auth: "session", scope: "account",
    query: S.socialTagSearchQuery, response: S.socialTagSearchResponse,
    rateLimit: { limit: 40, windowMs: MIN },
  },
  // The tagged person takes their OWN tag off a post / a comment: there is no tag id to name or guess, and nothing
  // else can change. 404 not_found for anyone not tagged there, for a tag already off, and for an id nobody has.
  "social.removePostTag": {
    method: "DELETE", path: "/social/posts/{id}/tags/me", auth: "session", scope: "account",
    params: S.socialPostParams, response: S.okResponse,
    rateLimit: write(60, 10 * MIN),
  },
  "social.removeCommentTag": {
    method: "DELETE", path: "/social/comments/{id}/tags/me", auth: "session", scope: "account",
    params: S.socialPostParams, response: S.okResponse,
    rateLimit: write(60, 10 * MIN),
  },
  // A post's photo, outside the Gallery: the photo store's upload handshake
  // (only into social-photos/<you>/, at most 20 a day), then registering the
  // one file, which runs the image check. Refusals: 400 invalid; 403
  // not_member; 409 duplicate; 429 rate_limited; 503 not_configured.
  "social.photoUpload": {
    method: "POST", path: "/social/clubs/{clubId}/photos/upload", auth: "session", scope: "account",
    params: S.socialPhotoParams, body: S.socialPhotoUploadRequest, response: S.socialPhotoUploadResponse,
    rateLimit: write(60, 10 * MIN),
  },
  "social.photoAdd": {
    method: "POST", path: "/social/clubs/{clubId}/photos", auth: "session", scope: "account",
    params: S.socialPhotoParams, body: S.socialPhotoAddRequest, response: S.socialPhotoAddResponse,
    rateLimit: write(30, 10 * MIN),
  },
  // The composer's link preview (C8c): the server fetches the person's own link (or answers from its cache). Every
  // fetch also counts against the person and their address on the server; a cached answer doesn't.
  "social.linkPreview": {
    method: "POST", path: "/social/link-preview", auth: "session", scope: "account",
    body: S.socialLinkPreviewRequest, response: S.socialLinkPreviewResponse,
    rateLimit: write(30, 10 * MIN),
  },
  // A club's latest weekly recap (build sheet item 2.5), for its club page. A club where the person has no
  // Community, or none at all, answers `recap: null`; module_off and suspended as for every social.* endpoint.
  "social.clubRecap": {
    method: "GET", path: "/social/clubs/{clubId}/recap", auth: "session", scope: "account",
    params: S.socialRecapParams, response: S.socialRecapResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
});
