// The pages been to, by their place in the history (the router's index), so the top bar's Back can name the page it
// returns to (lib/nav-v2.ts backLabelV2) and a "back to" link can tell whether that page is the one just before
// (lib/back.ts). Kept for the browser tab, as its history is: a reload finds both. The new navigation only (loaded by
// lib/nav-v2-load.ts).
const KEY = "lp.trail";
let trail: (string | null)[] | null = null;

function read(): (string | null)[] {
  if (trail) return trail;
  try {
    const kept: unknown = JSON.parse(globalThis.sessionStorage?.getItem(KEY) ?? "[]");
    trail = Array.isArray(kept) ? (kept as (string | null)[]) : [];
  } catch {
    trail = [];
  }
  return trail;
}

/** The page at this place in the history now (a push or a replace writes over what was there). */
export function noteTrail(index: number, pathname: string): void {
  const t = read();
  if (t[index] === pathname) return;
  t[index] = pathname;
  try {
    globalThis.sessionStorage?.setItem(KEY, JSON.stringify(t));
  } catch {
    // No room, or storage switched off: Back still works, only its name is the parent's after a reload.
  }
}

/** The page just before this place in the history, when it is known. */
export function cameFrom(index: number): string | null {
  return index > 0 ? (read()[index - 1] ?? null) : null;
}
