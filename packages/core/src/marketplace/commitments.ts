// A buyer's commitment to a listing, and the terms it was made on
// (Marketplace plan, Task 1 and Global Constraints). Pure: no I/O.
import { cleanText } from "../social/rules.ts";
import { cleanDescription, type ListingStatus } from "./rules.ts";

/**
 * `requested`: the buyer tapped "I want to buy". `confirmed`: the seller
 * accepted them (the contact button appears for those two). The other three
 * are final.
 */
export const COMMIT_STATES = ["requested", "confirmed", "declined", "withdrawn", "released"] as const;
export type CommitState = (typeof COMMIT_STATES)[number];

/** `confirm`, `decline`, `release`: the seller. `withdraw`: the buyer. */
export const COMMIT_EVENTS = ["confirm", "decline", "withdraw", "release"] as const;
export type CommitEvent = (typeof COMMIT_EVENTS)[number];

const NEXT: Record<CommitState, Partial<Record<CommitEvent, CommitState>>> = {
  requested: { confirm: "confirmed", decline: "declined", withdraw: "withdrawn" },
  // A confirmed buyer may still back out; the seller releases rather than declines.
  // Either way a `committed` listing goes back to `active`: see listingAfterCommitEvent.
  confirmed: { withdraw: "withdrawn", release: "released" },
  declined: {},
  withdrawn: {},
  released: {},
};

/** The state after `event`, or null when the event isn't allowed from `current` (nothing is repeated). */
export function nextCommitState(current: CommitState, event: CommitEvent): CommitState | null {
  return NEXT[current]?.[event] ?? null;
}

/** True for a state nothing can leave. */
export const isFinalCommitState = (state: CommitState): boolean => COMMIT_EVENTS.every((e) => nextCommitState(state, e) === null);

/**
 * The listing's status after a commitment event, or null when the event is
 * refused: the commitment can't take it, or a seller confirms a buyer on a
 * listing that isn't `active`.
 *
 * - `confirm` takes an `active` listing to `committed`.
 * - `withdraw` or `release` of a confirmed buyer takes a `committed` listing
 *   back to `active`. Only from `committed`: a `sold`, `expired` or
 *   `removed` listing stays as it is (the commitment still ends).
 * - Anything else (a requested buyer withdrawing or declined) leaves the
 *   listing as it was.
 */
export function listingAfterCommitEvent(listing: ListingStatus, commitment: CommitState, event: CommitEvent): ListingStatus | null {
  const next = nextCommitState(commitment, event);
  if (next === null) return null;
  if (next === "confirmed") return listing === "active" ? "committed" : null;
  if (commitment === "confirmed" && listing === "committed") return "active";
  return listing;
}

// ── The terms version ───────────────────────────────────────────────────────

/**
 * What a buyer commits to. A change to any of these makes a new terms version.
 * `deliveryOptions` counts only when an option is TAKEN AWAY: a buyer who
 * committed because the seller delivers must not be confirmed on pick-up
 * only. Adding a way to get the item takes nothing from anyone, so it
 * withdraws nobody.
 */
export const TERM_FIELDS = ["title", "description", "priceMinor", "condition", "photoIds", "deliveryOptions"] as const;

export type ListingTerms = {
  title: string;
  description: string;
  priceMinor: number;
  condition: string;
  photoIds: readonly number[];
  /** Left out by callers from before the choice existed: then it is never a change. */
  deliveryOptions?: readonly string[];
};

/** A title as `checkListing` saves it; a value that isn't a title is compared as it is. */
function cleanTitle(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const clean = cleanText(raw, Number.POSITIVE_INFINITY);
  return clean.ok ? clean.text : "";
}

/**
 * True when the patch changes the terms: a different title, description,
 * price, condition, or photo list (a new order counts: the first photo is
 * the one buyers see). Fields the patch leaves out, or sets to what they
 * were, don't count; nor do the category, sport or town. Delivery options
 * count when one the buyers could rely on is taken away (see TERM_FIELDS). The title and
 * description are compared as `checkListing` saves them (trimmed, spaces
 * collapsed, blank lines made one), so trailing blank lines are no change.
 */
export function termsChanged(before: ListingTerms, patch: Partial<ListingTerms> & { readonly [field: string]: unknown }): boolean {
  return TERM_FIELDS.some((field) => {
    const next = patch[field];
    if (next === undefined) return false;
    if (field === "photoIds") {
      const was = before.photoIds;
      return !Array.isArray(next) || next.length !== was.length || next.some((id, i) => id !== was[i]);
    }
    if (field === "deliveryOptions") {
      const was = before.deliveryOptions;
      if (was === undefined) return false;
      return !Array.isArray(next) || was.some((option) => !next.includes(option));
    }
    if (field === "title") return cleanTitle(next) !== cleanTitle(before.title);
    if (field === "description") return cleanDescription(next) !== cleanDescription(before.description);
    return next !== before[field];
  });
}

/** The listing's terms version after an edit: one more when the terms changed. */
export const nextTermsVersion = (current: number, changed: boolean): number => (changed ? current + 1 : current);

/** A seller can confirm a buyer only on the terms the buyer saw. */
export const isCurrentTerms = (commitmentVersion: number, listingVersion: number): boolean => commitmentVersion === listingVersion;

// ── The contact step ────────────────────────────────────────────────────────

/**
 * The `mailto:` link the app opens from the contact button. The API sends
 * the address and the subject as JSON (never a link), and both are encoded
 * here as one value each, so a title holding "&cc=", "?body=" or a line
 * break can't add a recipient, a body or a header.
 */
export function contactMailto(email: string, subject: string): string {
  return `mailto:${encodeURIComponent(email).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}`;
}
