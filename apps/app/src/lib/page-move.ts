// Into a page of its own and back out of it, as a pushed screen moves (styles/app.css, "Into a page of its own").
//
// Where the browser has view transitions (Chromium and Android's WebView; Safari and iOS's web view from 18), the page
// you leave and the page you reach are drawn as two pictures that move as a pair: forward, the new page comes in from the
// trailing side over the one you leave, which steps back a little; Back is the same move reversed, the page slides off to
// the trailing side and the one under it (Home, where you left it) comes forward from just behind. Only those pictures
// move: the page itself is laid out once, at its final place and scroll, before its first frame (tests/e2e APP83).
// Elsewhere (iOS 15 to 17) the shell's own CSS move does it (Shell.tsx data-enter).
//
// Every way of moving goes through the router's load (a link, the top bar's Back, the Duo's system Back, Android's back
// button, the browser's own), so this wraps it: the old page is pictured before anything of the new one is drawn.
import type { AnyRouter } from "@tanstack/react-router";
import { backTarget } from "./nav.ts";

export type Move = "forward" | "back";

/** A move between a page and one it opened: "forward" into an inner page, "back" out of one; null for a tab, a redirect, a reload. */
export function moveOf(action: string | undefined, from: string | undefined, to: string): Move | null {
  if (!from || from === to) return null;
  if (action === "PUSH" || action === "FORWARD") return backTarget(to) ? "forward" : null;
  return action === "BACK" && backTarget(from) ? "back" : null;
}

const root = typeof document === "undefined" ? null : document.documentElement;
let hold: Promise<unknown> | undefined;

/** True while a view transition carries the move: the shell's own CSS move stays off (it would move the page twice). */
export const moving = () => !!root?.dataset.move;

/** The new page is pictured only once this settles (on a Duo: the system's bars have taken their new room). */
export const holdMove = (p: Promise<unknown>) => void (hold = p);

export function startMoves(router: AnyRouter): void {
  if (!root || !("startViewTransition" in document)) return;
  // A back the browser has already animated (Safari's swipe from the edge): no second move.
  let shown = false;
  addEventListener("popstate", (e) => void (shown = !!(e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition), true);
  const load = router.load;
  let current: ViewTransition | undefined;
  router.load = (opts) => {
    const move = shown ? null : moveOf(opts?.action?.type, router.state.location.pathname, router.history.location.pathname);
    shown = false;
    if (!move) return load(opts);
    root.dataset.move = move;
    let done: Promise<void> = Promise.resolve();
    const t = (current = document.startViewTransition(() => {
      // A page whose code or data is slow: no frozen screen; it comes as any page does (its skeleton, LazySkeleton.tsx).
      const slow = setTimeout(() => {
        t.skipTransition();
        delete root.dataset.move;
      }, 300);
      return (done = load(opts)).then(() => (clearTimeout(slow), hold)).finally(() => (hold = undefined));
    }));
    // (A move started before this one ended skips this one: its end leaves the new one's mark alone.)
    void t.finished.finally(() => current === t && delete root.dataset.move);
    return t.updateCallbackDone.then(() => done, () => done);
  };
}
