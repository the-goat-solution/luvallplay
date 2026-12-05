// The account (the same in every club): the `account.*` endpoints of the players' app API.
import { defineEndpoints, MIN } from "../endpoint.ts";
import * as S from "../schemas.ts";

export const accountEndpoints = defineEndpoints("account", {
  "account.profile": {
    method: "GET", path: "/account/profile", auth: "session", scope: "account",
    response: S.profileResponse,
    rateLimit: { limit: 120, windowMs: MIN },
  },
  "account.details": {
    method: "POST", path: "/account/details", auth: "session", scope: "account",
    body: S.detailsRequest, response: S.okResponse,
    rateLimit: { limit: 30, windowMs: MIN },
  },
  // 400 invalid_number: not a mobile number. Changing the number drops its confirmation.
  "account.phone": {
    method: "POST", path: "/account/phone", auth: "session", scope: "account",
    body: S.phoneRequest, response: S.phoneResponse,
    rateLimit: { limit: 10, windowMs: MIN },
  },
  // Report a problem (a bug or an error message): platform staff are told. 400 bad_request: the words are too short or too long.
  "account.bugReport": {
    method: "POST", path: "/account/bug-report", auth: "session", scope: "account",
    body: S.bugReportRequest, response: S.okResponse,
    rateLimit: { limit: 5, windowMs: 60 * MIN },
  },
  "account.language": {
    method: "POST", path: "/account/language", auth: "session", scope: "account",
    body: S.languageRequest, response: S.okResponse,
    rateLimit: { limit: 30, windowMs: MIN },
  },
  "account.privacy": {
    method: "POST", path: "/account/privacy", auth: "session", scope: "account",
    body: S.privacyRequest, response: S.okResponse,
    rateLimit: { limit: 30, windowMs: MIN },
  },
  // How the person plays (build sheet item 1.1), per sport; private to them. PUT saves one sport's answers (a missing
  // one is cleared) and answers with the whole list. 400 bad_request: an unknown word or sport.
  "account.playing": {
    method: "GET", path: "/account/playing", auth: "session", scope: "account",
    response: S.playingResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "account.savePlaying": {
    method: "PUT", path: "/account/playing", auth: "session", scope: "account",
    body: S.playingProfileRequest, response: S.playingResponse,
    rateLimit: { limit: 30, windowMs: MIN },
  },
  "account.photo": {
    method: "POST", path: "/account/photo", auth: "session", scope: "account",
    body: S.photoRequest, response: S.photoResponse,
    rateLimit: { limit: 10, windowMs: 60 * MIN },
  },
  "account.removePhoto": {
    method: "DELETE", path: "/account/photo", auth: "session", scope: "account",
    response: S.photoResponse,
    rateLimit: { limit: 10, windowMs: 60 * MIN },
  },
  // 403 forbidden: not an admin of this club. 403 step_up: signed in more than
  // 12 hours ago; confirm with a fresh code first (403, not 401, so the app
  // doesn't treat it as signed out).
  "account.adminHandoff": {
    method: "POST", path: "/account/admin-handoff", auth: "session", scope: "account",
    body: S.emptyRequest, response: S.adminHandoffResponse,
    rateLimit: { limit: 10, windowMs: MIN },
  },
  // 409 last_owner: the club's only owner hands over first. Signs the person
  // out everywhere; payment records stay with the club.
  "account.delete": {
    method: "POST", path: "/account/delete", auth: "session", scope: "account",
    body: S.deleteAccountRequest, response: S.okResponse,
    rateLimit: { limit: 5, windowMs: 60 * MIN },
  },
  "account.export": {
    method: "GET", path: "/account/export", auth: "session", scope: "account",
    response: S.exportResponse,
    rateLimit: { limit: 10, windowMs: 60 * MIN },
  },
  "account.dismissWelcome": {
    method: "POST", path: "/account/welcome-dismissed", auth: "session", scope: "account",
    body: S.emptyRequest, response: S.okResponse,
    rateLimit: { limit: 30, windowMs: MIN },
  },
  // Push notifications (the store app). 503 unavailable: this server can't
  // keep a device's address (no key set), so nothing was stored.
  "account.push": {
    method: "GET", path: "/account/push", auth: "session", scope: "account",
    response: S.pushResponse,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "account.pushDevice": {
    method: "POST", path: "/account/push/device", auth: "session", scope: "account",
    body: S.pushDeviceRequest, response: S.okResponse,
    rateLimit: { limit: 20, windowMs: MIN },
  },
  "account.pushRemoveDevice": {
    method: "POST", path: "/account/push/device/remove", auth: "session", scope: "account",
    body: S.pushRemoveDeviceRequest, response: S.okResponse,
    rateLimit: { limit: 20, windowMs: MIN },
  },
  "account.pushKinds": {
    method: "POST", path: "/account/push/kinds", auth: "session", scope: "account",
    body: S.pushKindsRequest, response: S.pushKindsResponse,
    rateLimit: { limit: 30, windowMs: MIN },
  },
  // How the person is notified: by email, in the app's Inbox. (Push has its own endpoints above.)
  "account.notifyChannels": {
    method: "GET", path: "/account/notify-channels", auth: "session", scope: "account",
    response: S.notifyChannels,
    rateLimit: { limit: 60, windowMs: MIN },
  },
  "account.setNotifyChannels": {
    method: "POST", path: "/account/notify-channels", auth: "session", scope: "account",
    body: S.notifyChannelsRequest, response: S.notifyChannels,
    rateLimit: { limit: 30, windowMs: MIN },
  },
});
