// The lineup section's small pure pieces (item 1.4): which sentence a refusal
// gets, and what the build form starts with. No React, so tests import it.
import type { LineupKey } from "@luvallplay/i18n/lineup";

/** The server's refusal codes (apps/web/lib/polls/lineup-store.ts) and their sentences. */
export const LINEUP_ERRORS: Readonly<Record<string, LineupKey>> = {
  poll_open: "err_poll_open",
  courts_invalid: "err_courts_invalid",
  per_court_invalid: "err_per_court_invalid",
  unknown_option: "err_unknown_option",
  published: "err_published",
  not_published: "err_not_published",
  started: "err_started",
  already_in: "err_already_in",
  already_out: "err_already_out",
  not_in_lineup: "err_not_in_lineup",
  no_lineup: "err_no_lineup",
  conflict: "err_conflict",
  forbidden: "err_forbidden",
  not_member: "err_not_member",
};

/** The sentence for a refusal (the server's code), or the general one. */
export function lineupErrorKey(err: unknown): LineupKey {
  const code = (err as { code?: string } | null)?.code ?? "";
  return LINEUP_ERRORS[code] ?? "err_failed";
}

/** Players per court the form starts with: doubles, the common club night. */
export const DEFAULT_PER_COURT = 4;

/** Courts the form starts with: as many as the time's places fill (1 to 20), else 2. */
export function defaultCourts(capacity: number | null, perCourt: number): number {
  if (capacity === null || perCourt < 1) return 2;
  return Math.min(20, Math.max(1, Math.floor(capacity / perCourt)));
}
