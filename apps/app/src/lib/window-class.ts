// Window classes (build plan §4.4): the width decides the navigation.
// The same numbers are in styles/app.css as media queries; a test keeps
// the two in step.

export type WindowClass = "compact" | "medium" | "expanded" | "large";
export type NavKind = "bar" | "side" | "rail" | "sidebar";

export const BREAKPOINTS = { medium: 600, expanded: 840, large: 1200 } as const;

export function windowClass(width: number): WindowClass {
  if (width >= BREAKPOINTS.large) return "large";
  if (width >= BREAKPOINTS.expanded) return "expanded";
  if (width >= BREAKPOINTS.medium) return "medium";
  return "compact";
}

/**
 * Compact: bottom tab bar. Medium and expanded: navigation rail. Large:
 * sidebar. (A compact window on a screen the outer display's shape gets the
 * side bar instead: navFor.)
 */
export function navKind(cls: WindowClass): NavKind {
  return cls === "compact" ? "bar" : cls === "large" ? "sidebar" : "rail";
}

/** How wide a screen's narrow side is for its long side, at least, to count as "short and wide". */
export const SIDE_MIN_ASPECT = 0.6;

/**
 * iPhone Duo's outer display, and any screen its shape: Apple puts the bars
 * there as a vertical bar on the trailing edge, icons only (its iPhone Duo
 * guidance; its own apps do it). Here that is the "side" navigation, for a
 * compact window that fills the width of a screen that is wide for its
 * height (about 466 × 678 points on the outer display; every other iPhone is
 * under 0.5).
 *
 * The screen, not the window, decides the shape, so these keep the bottom
 * bar: a phone whose keyboard shortens the window, Split View and Slide Over
 * (a window narrower than its screen), and a narrow browser window.
 */
export function sideNav(width: number, screen: { width: number; height: number }): boolean {
  if (windowClass(width) !== "compact") return false;
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  if (!(short > 0) || short / long < SIDE_MIN_ASPECT) return false;
  return Math.abs(width - screen.width) <= 2 && screen.width <= screen.height;
}

/**
 * iPhone Duo's two displays in points, short side first: the outer display
 * (about 466 × 678) and the inner display opened flat (about 669 × 951). Other
 * screens that are near them in shape (an iPad's 4:3) are not near them in size.
 */
const DUO_DISPLAYS: readonly (readonly [number, number])[] = [[466, 678], [669, 951]];
/** How far a screen's side may be from a Duo display's and still be it (points: the outer display reports 458 or 466 by the OS version). */
const DUO_TOLERANCE = 10;

/**
 * iPhone Duo held sideways (either display), its window filling the screen
 * and not split by a fold: the same side navigation as the outer display held
 * upright, so the tabs stay on the trailing edge, in the column the system's
 * status keeps there, and the display's width is the page's. `screen` is as the
 * browser reports it, which on iOS stays upright however the phone is turned,
 * so only its sorted sides are compared. A book (fold reported) keeps its own
 * layout: nothing may sit across the hinge.
 */
export function duoLandscape(width: number, height: number, screen: { width: number; height: number }, folded = false): boolean {
  if (folded || !(width > height)) return false;
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  if (Math.abs(width - long) > 2) return false;
  return DUO_DISPLAYS.some(([s, l]) => Math.abs(short - s) <= DUO_TOLERANCE && Math.abs(long - l) <= DUO_TOLERANCE);
}

/** The navigation for this window on this screen (`height` and `folded` only matter for a Duo held sideways). */
export function navFor(width: number, screen: { width: number; height: number }, win?: { height: number; folded: boolean }): NavKind {
  if (win && duoLandscape(width, win.height, screen, win.folded)) return "side";
  return sideNav(width, screen) ? "side" : navKind(windowClass(width));
}
