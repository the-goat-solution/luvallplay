// Into a page of its own and back out of it, as a pushed screen moves (styles/app.css, "Into a page of its own").
//
// Where the browser has view transitions (Chromium and Android's WebView; Safari and iOS's web view from 18), the page
// you leave and the page you reach are drawn as two pictures that move as a pair: forward, the new page comes in from the
// trailing side over the one you leave, which steps back a little; Back is the same move reversed, the page slides off to
// the trailing side and the one under it (Home, where you left it) comes forward from just behind. Only those pictures
// move: the page itself is laid out once, at its final place and scroll, before its first frame (tests/e2e APP83).
// Elsewhere (iOS 15 to 17, reduced motion, a low-end Android phone) the shell's own CSS move does it, or nothing
// (Shell.tsx data-enter), told by lastMove() which kind of move the last load was.
//
// Every way of moving goes through the router's load (a link, the top bar's Back, the Duo's system Back, Android's back
// button, the browser's own), so this wraps it: the old page is pictured before anything of the new one is drawn.
import type { AnyRouter } from "@tanstack/react-router";
import { backTarget } from "./nav.ts";
import { navV2 } from "./nav-v2-load.ts";

export type Move = "forward" | "back";
/** What the last load was: a move, a move the browser has already animated ("ua": Safari's swipe from the edge), or none. */
export type MoveKind = Move | "ua" | null;

/** Which pages have a Back, by the rules of the navigation in use. */
const rules = () => navV2?.backTargetV2 ?? backTarget;

/** A move between a page and one it opened: "forward" into an inner page, "back" out of one; null for a tab, a redirect, a reload. */
export function moveOf(action: string | undefined, from: string | undefined, to: string, backOf: (pathname: string) => unknown = rules()): Move | null {
  if (!from || from === to) return null;
  if (action === "PUSH" || action === "FORWARD") return backOf(to) ? "forward" : null;
  return action === "BACK" && backOf(from) ? "back" : null;
}

/** Whether a view transition may carry a move: the browser has them, motion is welcome, and the phone isn't a low-end Android. */
export function canTransition(w: Window & typeof globalThis = window): boolean {
  const n = w.navigator as Navigator & { deviceMemory?: number };
  const lowEnd = /Android/.test(n.userAgent) && ((n.deviceMemory ?? 8) <= 2 || (n.hardwareConcurrency || 8) <= 4);
  return "startViewTransition" in w.document && !lowEnd && !w.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

let asked: Move | null = null;
/**
 * The next load is Back with no page to go back to (a link from outside opened this one): it replaces this page with
 * the one it belongs under, and moves as Back does.
 */
export const asBack = () => void (asked = "back");

const root = typeof document === "undefined" ? null : document.documentElement;
type Transit = { t?: ViewTransition; slow?: number; hold?: Promise<unknown> };
let current: Transit | undefined;
let last: MoveKind = null;

/** The kind of the last load (the shell's CSS move runs only for a move, never twice over the browser's own). */
export const lastMove = (): MoveKind => last;

/** True while a view transition carries the move: the shell's own CSS move stays off (it would move the page twice). */
export const moving = () => !!current && !!root?.dataset.move;

/** The new page is pictured only once this settles (on a Duo: the system's bars have taken their new room). */
export const holdMove = (p: Promise<unknown>) => void (current && (current.hold = p));

export function startMoves(router: AnyRouter): void {
  if (!root) return;
  // A back the browser has already animated (Safari's swipe from the edge): no second move, of either kind.
  let shown = false;
  addEventListener("popstate", (e) => void (shown = !!(e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition), true);
  const load = router.load;
  router.load = (opts) => {
    const move = asked ?? moveOf(opts?.action?.type, router.state.location.pathname, router.history.location.pathname);
    asked = null;
    last = move && shown ? "ua" : move;
    shown = false;
    if (last !== "forward" && last !== "back") return load(opts);
    if (!canTransition()) return load(opts);
    // A newer move ends the one before: its timer and its mark are its own.
    if (current) clearTimeout(current.slow);
    const m: Transit = {};
    let done: Promise<void> = Promise.resolve();
    root.dataset.move = last;
    try {
      m.t = document.startViewTransition(() => {
        // A page whose code or data is slow: no frozen screen; it comes as any page does (its skeleton, LazySkeleton.tsx).
        m.slow = window.setTimeout(() => {
          if (current !== m) return;
          m.t?.skipTransition();
          delete root.dataset.move;
        }, 300);
        return (done = load(opts)).then(() => (clearTimeout(m.slow), m.hold));
      });
    } catch {
      delete root.dataset.move;
      return load(opts);
    }
    current = m;
    m.t.ready.catch(() => {});
    void m.t.finished
      .catch(() => {})
      .finally(() => {
        if (current !== m) return;
        current = undefined;
        delete root.dataset.move;
      });
    return m.t.updateCallbackDone.then(() => done, () => done);
  };
}
