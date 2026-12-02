// How much of the window the on-screen keyboard covers, for a screen whose
// main button must stay reachable while someone types (the club feed's Join,
// the share sheets' caption).
//
// Why it is needed: the shell is exactly the window's height (styles/app.css
// .shell, 100dvh) and only its content scrolls (.shell-main, with
// overscroll-behavior: contain, so a scroll never carries on to the page).
// iOS (Safari and the app's web view) doesn't shorten the page for the
// keyboard, it lays the keyboard over it, and `interactive-widget=
// resizes-content` (index.html) is Chrome's alone. So with the keyboard up, the
// bottom of the content's scroll sits under the keyboard, and the last things
// in it (a form's button) can't be scrolled into view: the content is already
// at its end, and the page itself, which iOS would move, never gets the swipe.
// The visual viewport does shrink: the difference is the keyboard.
//
// useKeyboardInset() puts it in `--keyboard-inset` on the page's root while the
// screen that asks for it is open (a sheet fixed to the window lifts its bottom
// edge by it). Given the screen's own element, it also sets `--keyboard-lift`
// there: how far the keyboard reaches above the bottom room the element's
// scroller already keeps (its padding, which a sticky bar stands on), so a
// sticky bar lifts by that and the element adds it below itself; and a field
// being typed in that the risen bar (marked data-keyboard-bar) would cover is
// scrolled back above it. Loaded with those screens only.
import { useEffect, type RefObject } from "react";

/** Less than this is the browser's own bars moving, or rounding: not a keyboard. */
const MIN_KEYBOARD = 80;

/**
 * The keyboard's height over the layout viewport (px): the part of the window below what can be seen. 0 when the page
 * is pinch-zoomed (the visual viewport is smaller then for another reason) or when the gap is too small to be a keyboard.
 */
export function keyboardInset(layoutHeight: number, view: { height: number; offsetTop: number; scale?: number }): number {
  if ((view.scale ?? 1) > 1.01) return 0;
  const covered = Math.round(layoutHeight - view.height - view.offsetTop);
  return covered >= MIN_KEYBOARD ? covered : 0;
}

/** How far a sticky bar must rise for the keyboard: what the keyboard covers beyond the scroller's own bottom padding. */
export function keyboardLift(inset: number, scrollerPaddingBottom: number): number {
  return Math.max(0, Math.round(inset - scrollerPaddingBottom));
}

/** Room kept between a field and the bar above the keyboard (px). */
const FIELD_GAP = 8;

/** How far to scroll so a field's bottom edge is FIELD_GAP above the bar's top; 0 when it already is. */
export function overlapOf(fieldBottom: number, barTop: number): number {
  return Math.max(0, Math.ceil(fieldBottom - barTop + FIELD_GAP));
}

/** The element's nearest ancestor that scrolls up and down (the shell's content, or the shell itself on the side layout). */
function scrollerOf(el: Element): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if (y === "auto" || y === "scroll") return p;
  }
  return null;
}

export function useKeyboardInset(target?: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const inset = keyboardInset(root.clientHeight, view);
        root.style.setProperty("--keyboard-inset", `${inset}px`);
        const el = target?.current;
        if (el) {
          const scroller = scrollerOf(el);
          const pad = scroller ? parseFloat(getComputedStyle(scroller).paddingBottom) || 0 : 0;
          el.style.setProperty("--keyboard-lift", `${keyboardLift(inset, pad)}px`);
          // The bar has risen over the field being typed in: the content scrolls it back above the bar.
          const bar = el.querySelector("[data-keyboard-bar]");
          const field = document.activeElement;
          if (inset > 0 && scroller && bar && field instanceof HTMLElement && el.contains(field) && !bar.contains(field)) {
            const over = overlapOf(field.getBoundingClientRect().bottom, bar.getBoundingClientRect().top);
            if (over > 0) scroller.scrollBy({ top: over });
          }
        }
        // The keyboard has gone: iOS sometimes leaves the page itself scrolled by the amount it moved it to show the
        // field, which in this shell (the window's height, never scrolled) cuts off the top and leaves a gap below.
        if (inset === 0 && window.scrollY !== 0) window.scrollTo(0, 0);
      });
    };
    update();
    const form = target?.current;
    view.addEventListener("resize", update);
    view.addEventListener("scroll", update);
    form?.addEventListener("focusin", update);
    return () => {
      cancelAnimationFrame(frame);
      view.removeEventListener("resize", update);
      view.removeEventListener("scroll", update);
      form?.removeEventListener("focusin", update);
      root.style.removeProperty("--keyboard-inset");
      target?.current?.style.removeProperty("--keyboard-lift");
    };
  }, [target]);
}
