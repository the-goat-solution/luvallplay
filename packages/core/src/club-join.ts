// Joining a club (3-week build sheet item 1.2: groups with three privacy
// levels). A group IS a club (decided 3 Dec 2026): the club's privacy level
// lives on tenants (migration 0044) and a join request in club_join_requests.
//
//   public   anyone can join (today's behaviour, and the default for every
//            club): the invite link lets you in, and a "Join" button does too.
//            Listed in the club directory when the club opted in.
//   request  listed when opted in; a non-member asks to join and a club owner
//            or admin approves or declines. The club's invite link (with its
//            code) still lets someone straight in.
//   private  invite only: never listed, never shown to a non-member, and the
//            only way in is the club's invite link (with its code).
//
// Juniors have no accounts (a guardian books for them), so none of this
// applies to them: only an account can join or ask.
//
// Pure: the API (apps/web/lib/club-join) asks these and never decides on its own.
import { cleanText } from "./social/rules.ts";

export const CLUB_PRIVACY = ["public", "request", "private"] as const;
export type ClubPrivacy = (typeof CLUB_PRIVACY)[number];
/** Every club before item 1.2 behaves as `public`, so that is the default (migration 0044). */
export const DEFAULT_CLUB_PRIVACY: ClubPrivacy = "public";

export const JOIN_REQUEST_STATUSES = ["pending", "approved", "declined"] as const;
export type JoinRequestStatus = (typeof JOIN_REQUEST_STATUSES)[number];

/** Shared with the database's checks (migration 0044) and the API's schemas. */
export const JOIN_LIMITS = {
  /** The optional note to the club's admins. */
  message: 300,
  /** After a decline, the same person can ask again only after this many days (admins aren't asked over and over). */
  retryDays: 7,
  /** An invite code: base64url, this long. */
  inviteCodeLength: 22,
} as const;

export const isClubPrivacy = (v: unknown): v is ClubPrivacy => typeof v === "string" && (CLUB_PRIVACY as readonly string[]).includes(v);

/** A stored value as a privacy level: anything unknown (or missing, before migration 0044) is today's `public`. */
export function privacyOf(v: unknown): ClubPrivacy {
  return isClubPrivacy(v) ? v : DEFAULT_CLUB_PRIVACY;
}

/** Whether a club is in the directory: it opted in (tenants.theme.directory.listed), is active, and is not private. */
export function listedInDirectory(club: { privacy: unknown; listed: boolean; status: string }): boolean {
  return club.listed && club.status === "active" && privacyOf(club.privacy) !== "private";
}

/**
 * Whether a person may see the club's own page (its name and look on an
 * invite are public on purpose: that is how an invite works). A private
 * club is shown to its members, and to someone holding its invite link.
 */
export function clubVisibleTo(privacy: unknown, who: { member: boolean; invited: boolean }): boolean {
  return privacyOf(privacy) !== "private" || who.member || who.invited;
}

/** Owners and admins decide join requests and set the privacy level; a coach, member or guest doesn't. */
export function canManageJoining(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

/** The person asking, as the server sees them in this club. */
export type Joiner = {
  /** An active member already (or holds an owner, admin or coach role). */
  member: boolean;
  /** The club switched them off (club_members.status = 'disabled'): they can't join or ask. */
  disabled: boolean;
  /** Suspended by a moderator, or a deleted account: they can't join or ask. */
  suspended: boolean;
  /** Their open request, if any. */
  pending: boolean;
  /** When the club last declined them, if it did. */
  declinedAt?: string | null;
};

/** What the club's invite screen offers this person. */
export type JoinAction = "member" | "join" | "request" | "pending" | "invite_only" | "blocked";

/**
 * The one thing to show a signed-in person on the club's invite: they're in;
 * they can join (a public club, or any club through its invite link); they
 * can ask (a request club); they asked and wait; the club is invite only;
 * or they can't.
 */
export function joinAction(privacy: unknown, who: Joiner, invited: boolean): JoinAction {
  if (who.member) return "member";
  if (who.disabled || who.suspended) return "blocked";
  const p = privacyOf(privacy);
  if (p === "public" || invited) return "join";
  if (who.pending) return "pending";
  return p === "request" ? "request" : "invite_only";
}

export type JoinError = "already_member" | "blocked" | "invite_only" | "request_only";

/** Whether this person may join straight away: a public club, or any club with its invite link. */
export function checkJoin(privacy: unknown, who: Joiner, invited: boolean): { ok: true } | { ok: false; code: JoinError } {
  const action = joinAction(privacy, who, invited);
  if (action === "join") return { ok: true };
  if (action === "member") return { ok: false, code: "already_member" };
  if (action === "blocked") return { ok: false, code: "blocked" };
  return { ok: false, code: privacyOf(privacy) === "private" ? "invite_only" : "request_only" };
}

export type JoinRequestError = "already_member" | "blocked" | "already_pending" | "not_requestable" | "too_soon" | "message_too_long";

/**
 * A new join request, or the first thing wrong with it. Only a request club
 * takes requests (a public club is joined, a private one needs its link);
 * one open request per person; after a decline, not again for `retryDays`.
 * The message is optional, cleaned, at most 300 characters.
 */
export function checkJoinRequest(
  privacy: unknown,
  who: Joiner,
  message: unknown,
  now: Date,
): { ok: true; message: string | null } | { ok: false; code: JoinRequestError } {
  if (who.member) return { ok: false, code: "already_member" };
  if (who.disabled || who.suspended) return { ok: false, code: "blocked" };
  if (privacyOf(privacy) !== "request") return { ok: false, code: "not_requestable" };
  if (who.pending) return { ok: false, code: "already_pending" };
  if (who.declinedAt) {
    const since = now.getTime() - Date.parse(who.declinedAt);
    if (Number.isFinite(since) && since < JOIN_LIMITS.retryDays * 24 * 60 * 60 * 1000) return { ok: false, code: "too_soon" };
  }
  const text = joinMessage(message);
  return text.ok ? { ok: true, message: text.message } : { ok: false, code: "message_too_long" };
}

/** The optional note, cleaned (one line of spaces, no hidden characters); null when nothing was written. */
export function joinMessage(raw: unknown): { ok: true; message: string | null } | { ok: false } {
  if (raw === undefined || raw === null) return { ok: true, message: null };
  const c = cleanText(raw, JOIN_LIMITS.message);
  if (c.ok) return { ok: true, message: c.text };
  return c.code === "required" ? { ok: true, message: null } : { ok: false };
}

export type DecideError = "forbidden" | "not_found" | "decided";

/** Whether `role` may decide a request that is `status` now: an owner or admin, on a pending request. */
export function checkDecide(role: string | null | undefined, status: JoinRequestStatus | null): { ok: true } | { ok: false; code: DecideError } {
  if (!canManageJoining(role)) return { ok: false, code: "forbidden" };
  if (status === null) return { ok: false, code: "not_found" };
  return status === "pending" ? { ok: true } : { ok: false, code: "decided" };
}

/** Whether a string is shaped like an invite code (the server compares it with the club's in constant time). */
export function isInviteCodeShape(v: unknown): v is string {
  return typeof v === "string" && v.length === JOIN_LIMITS.inviteCodeLength && /^[A-Za-z0-9_-]+$/.test(v);
}
