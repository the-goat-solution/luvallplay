// Joining a club (build sheet item 1.2), the small pure pieces: what the club's invite does for the person opening it,
// the invite code in its address, and which sentence a refusal gets. No React, so tests import it.
import type { ClubJoinKey } from "@luvallplay/i18n/club-join";

/** What the server says the invite offers (clubs.joinState's `action`). */
export type JoinAction = "member" | "join" | "request" | "pending" | "invite_only" | "blocked";

/**
 * What the invite screen does: sign in; wait; go into the club (today's flow); show what the club offers; or, for a club
 * this app's API doesn't serve yet ("elsewhere": one club per deployment, onboarding plan R6), point to the club's website.
 */
export type InviteStep = "signin" | "loading" | "enter" | "elsewhere" | Exclude<JoinAction, "member">;

/**
 * The invite's step. Signed out: sign in (a new account then comes back here). Signed in: a member goes straight in,
 * as an invite always did; so does everyone when the answer can't be had (an older server, no connection), which is
 * today's flow. Someone not in the club sees what it offers: join, ask, their open request, invite only, or why not.
 */
export function inviteStep(o: { signedIn: boolean; slug: string | null; action?: JoinAction | null; failed?: boolean; notHere?: boolean }): InviteStep {
  if (!o.signedIn) return "signin";
  // The server answered "no such club here": sending them Home would look like a link that does nothing.
  if (o.slug && o.notHere) return "elsewhere";
  if (!o.slug || o.failed) return "enter";
  if (!o.action) return "loading";
  return o.action === "member" ? "enter" : o.action;
}

/** Where a club the app can't open yet lives: its own website (https://<slug>.luvallplay.com), where its players sign in and book. */
export function clubSiteUrl(slug: string): string {
  return `https://${slug}.luvallplay.com`;
}

/** A club's name read from its address when nothing better is known: "one-day-or-day-one" is "One day or day one". */
export function nameFromSlug(slug: string): string {
  const words = slug.replace(/-+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Whether a failed call was the server saying this club isn't served here (404), as opposed to no connection or a fault. */
export function isNotHere(err: unknown): boolean {
  return (err as { status?: number } | null)?.status === 404;
}

/** The invite link's code (/c/<club>?invite=<code>), as the server takes it; undefined when there is none. */
export function inviteCodeFrom(search: unknown): string | undefined {
  const v = (search as { invite?: unknown } | null)?.invite;
  const s = typeof v === "string" || typeof v === "number" ? String(v) : "";
  return /^[A-Za-z0-9_-]{1,64}$/.test(s) ? s : undefined;
}

/** The server's refusal codes (apps/web/lib/app-club-join.ts) and their sentences. */
export const JOIN_ERRORS: Readonly<Record<string, ClubJoinKey>> = {
  too_soon: "err_too_soon",
  invite_only: "err_invite_only",
  request_only: "err_request_only",
  already_pending: "err_already_pending",
  blocked: "err_blocked",
  message_too_long: "err_message_too_long",
  forbidden: "err_forbidden",
  decided: "err_decided",
  not_found: "err_not_found",
  no_request: "err_no_request",
};

/** The sentence for a refusal (the server's code), or the general one. */
export function joinErrorKey(err: unknown): ClubJoinKey {
  const code = (err as { code?: string } | null)?.code ?? "";
  return JOIN_ERRORS[code] ?? "err_failed";
}

/** The note's length as the server counts it (characters, not UTF-16 units). */
export const noteLength = (note: string): number => [...note.trim()].length;
