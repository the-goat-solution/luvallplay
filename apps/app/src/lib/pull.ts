// The pull gestures of the shell's scroll, as iOS has them: pulling down from
// the top of a screen refreshes it (a ring fills, and past a point lets go to
// refresh), and pulling past the bottom stretches the page and lets it spring
// back, though it refreshes nothing. Both follow the finger with the same
// rubber band the system's own lists use, so nothing feels different from
// the rest of the phone. The numbers and the rules live here, pure, so they
// are tested; components/PullToRefresh.tsx moves the page with them.

/** How far (px) the page is dragged down when a refresh is let go of: past this it refreshes. */
export const PULL_TRIGGER = 68;
/** The most the page follows a finger at the top (the ring's room), and the most it is lifted at the bottom. */
export const PULL_LIMIT_TOP = 140;
export const PULL_LIMIT_BOTTOM = 168;
/** A finger must have moved this far (px) before a pull is told from a tap or a scroll start. */
export const PULL_SLACK = 6;
/** The refresh shows for at least this long (ms), so a fast answer still reads as an answer. */
export const REFRESH_MIN_MS = 700;

/**
 * The rubber band: what a finger that has moved `dy` px drags the page, up to
 * `limit`. The shape of Apple's own curve, `(1 − 1/(x·c/d + 1))·d`, with c = 0.85
 * so a refresh is about 160px of finger: it follows closely at first and
 * gives more and more resistance.
 */
export function rubber(dy: number, limit: number, c = 0.85): number {
  if (!(dy > 0)) return 0;
  return (1 - 1 / ((dy * c) / limit + 1)) * limit;
}

/**
 * The stretch past the bottom, the way UIScrollView's is: Apple's constant (0.55) with the scroll view's own height as
 * the range, so a finger that has moved 150px on a 700px screen has dragged the page about 75px and it keeps giving
 * (a fixed small range made the stretch barely show). Capped, so a long drag never lifts the page off the screen.
 */
export function stretch(dy: number, height: number): number {
  return Math.min(PULL_LIMIT_BOTTOM, rubber(dy, Math.max(240, height), 0.55));
}

type Scroll = { scrollTop: number; scrollHeight: number; clientHeight: number };

/**
 * Which end a pull belongs to, given where the page is scrolled and which way
 * the finger moved (`dy` > 0 is down): down from the very top is a pull to
 * refresh; up from the very bottom a stretch. A page too short to scroll has
 * both ends. Anything else is just scrolling.
 */
export function pullEdge(el: Scroll, dy: number): "top" | "bottom" | null {
  if (dy > 0 && el.scrollTop <= 0) return "top";
  if (dy < 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1) return "bottom";
  return null;
}

/** What a pull of `distance` px (already on the rubber band) is: still short of the point, or past it. */
export function pullProgress(distance: number): { progress: number; ready: boolean } {
  const progress = Math.max(0, Math.min(1, distance / PULL_TRIGGER));
  return { progress, ready: distance >= PULL_TRIGGER };
}

/**
 * Whether a touch that begins on `target` may start a pull. Not on a dialog or
 * a screen that takes the touch for itself (the camera, a drawing, a field you
 * are typing in), which mark themselves `data-no-pull`.
 */
export function mayPull(target: { closest(selector: string): unknown } | null): boolean {
  if (!target) return false;
  return !target.closest("dialog, [role='dialog'], [data-no-pull], input, textarea, select, canvas, [contenteditable='true']");
}

/**
 * Whether this is an Apple touch screen (iPhone, iPad, or an iPad that says it is a Mac). There the page's own
 * scroller already rubber-bands, springs back and keeps its momentum the way the system's lists do, and reports how far
 * it is pulled past the top as a negative scrollTop; so pull to refresh only reads that (lib/pull-native.ts) and never
 * takes the touch over. Elsewhere (Android, a desktop browser with touch) the pull is drawn by lib/pull-gesture.ts.
 */
export function appleTouch(userAgent: string, platform: string, touchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (platform === "MacIntel" && touchPoints > 1);
}

type Field = { tagName: string; type?: string; value?: string; files?: { length: number } | null; textContent?: string | null };
/** Inputs that hold no words of the person's own: switches, buttons and the like. */
const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "hidden", "range", "color", "image"]);

/**
 * Whether the screen holds something the person hasn't sent yet: a field they are in (`active`), a text field or a
 * box with words in it (a post's draft, a reply, an inline form), or a chosen file. Refreshing then only asks for
 * the data again; the screen isn't drawn anew, which would throw that away.
 */
export function holdsInput(root: { querySelectorAll(selector: string): Iterable<Field> } | null | undefined, active?: unknown): boolean {
  if (!root) return false;
  for (const el of root.querySelectorAll("input, textarea, [contenteditable='true']")) {
    const type = (el.type ?? "").toLowerCase();
    if (el.tagName === "INPUT" && NOT_TEXT.has(type)) continue;
    if (el === active) return true;
    if (type === "file") {
      if ((el.files?.length ?? 0) > 0) return true;
    } else if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      if ((el.value ?? "").trim() !== "") return true;
    } else if ((el.textContent ?? "").trim() !== "") return true;
  }
  return false;
}
