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

/** The navigation for this window on this screen. */
export function navFor(width: number, screen: { width: number; height: number }): NavKind {
  return sideNav(width, screen) ? "side" : navKind(windowClass(width));
}
