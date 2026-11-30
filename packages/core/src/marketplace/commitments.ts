// A buyer's commitment to a listing, and the terms it was made on
// (Marketplace plan, Task 1 and Global Constraints). Pure: no I/O.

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
  // Either way the listing goes back to `active` (the database's job).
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

// ── The terms version ───────────────────────────────────────────────────────

/** What a buyer commits to. A change to any of these makes a new terms version. */
export const TERM_FIELDS = ["title", "description", "priceMinor", "condition", "photoIds"] as const;

export type ListingTerms = {
  title: string;
  description: string;
  priceMinor: number;
  condition: string;
  photoIds: readonly number[];
};

/**
 * True when the patch changes the terms: a different title, description,
 * price, condition, or photo list (a new order counts: the first photo is
 * the one buyers see). Fields the patch leaves out, or sets to what they
 * were, don't count; nor do the category, sport or town.
 */
export function termsChanged(before: ListingTerms, patch: Partial<ListingTerms> & { readonly [field: string]: unknown }): boolean {
  return TERM_FIELDS.some((field) => {
    const next = patch[field];
    if (next === undefined) return false;
    if (field === "photoIds") {
      const was = before.photoIds;
      return !Array.isArray(next) || next.length !== was.length || next.some((id, i) => id !== was[i]);
    }
    return next !== before[field];
  });
}

/** The listing's terms version after an edit: one more when the terms changed. */
export const nextTermsVersion = (current: number, changed: boolean): number => (changed ? current + 1 : current);

/** A seller can confirm a buyer only on the terms the buyer saw. */
export const isCurrentTerms = (commitmentVersion: number, listingVersion: number): boolean => commitmentVersion === listingVersion;
