// Pull to refresh on Apple touch screens, the way the system's own lists do it: the page's scroller keeps ALL its
// native behaviour (the rubber band at both ends, the spring back, momentum, the feel of the finger) and this only
// watches. WebKit reports how far the scroller is pulled past its top as a negative scrollTop, so the ring fills from
// that, and letting go while it is past the trigger refreshes. Nothing here moves the page, calls preventDefault, or
// listens to touchmove, so scrolling is never slower or different for having it (lib/pull-gesture.ts, which draws the
// pull itself, stays for Android and the web). The numbers are lib/pull.ts.
import { PULL_TRIGGER, REFRESH_MIN_MS, mayPull, pullProgress } from "./pull.ts";
import type { Gesture } from "./pull-gesture.ts";

/** Watches `box`; the ring is driven by `--pull` and `--ptr` on `root`. Returns what takes it away. */
export function attachNativePull({ root, box, head, latest }: Gesture): () => void {
  let touching = false;
  let allowed = false;
  let busy = false;
  let pulled = 0;

  const clear = () => {
    pulled = 0;
    for (const a of ["data-pull", "data-pull-ready"]) root.removeAttribute(a);
    for (const v of ["--pull", "--ptr"]) root.style.removeProperty(v);
  };

  const onStart = (e: TouchEvent) => {
    touching = e.touches.length === 1;
    allowed = touching && !busy && mayPull(e.target instanceof Element ? e.target : null);
    pulled = 0;
  };

  const onScroll = () => {
    if (!touching || !allowed || busy) return;
    const over = -box.scrollTop;
    if (!(over > 0)) {
      if (pulled > 0) clear();
      return;
    }
    if (pulled === 0) {
      // The ring sits under the fixed top bar, or at the screen's top where the head scrolls with the page.
      const top = latest.current.side ? 0 : (head.current?.getBoundingClientRect().bottom ?? 0);
      root.style.setProperty("--ptr-top", `${top}px`);
      root.setAttribute("data-pull", "top");
    }
    pulled = over;
    const { progress, ready } = pullProgress(over);
    root.style.setProperty("--pull", `${over}px`);
    root.style.setProperty("--ptr", String(progress));
    root.toggleAttribute("data-pull-ready", ready);
  };

  const onEnd = async () => {
    const was = pulled;
    touching = false;
    if (busy) return;
    if (!allowed || !pullProgress(was).ready) {
      clear();
      return;
    }
    busy = true;
    latest.current.onBusy(true);
    // The page springs back by itself; the ring stays under the bar, turning, while it works.
    root.removeAttribute("data-pull-ready");
    root.setAttribute("data-pull", "refreshing");
    root.style.setProperty("--pull", `${Math.round(PULL_TRIGGER * 0.72)}px`);
    root.style.setProperty("--ptr", "1");
    const started = Date.now();
    try {
      await latest.current.refresh();
    } catch {
      // A refresh that couldn't reach the server shows what was there (the offline notice says why).
    }
    await new Promise((r) => window.setTimeout(r, Math.max(0, REFRESH_MIN_MS - (Date.now() - started))));
    busy = false;
    latest.current.onBusy(false);
    clear();
  };

  box.addEventListener("touchstart", onStart, { passive: true });
  box.addEventListener("scroll", onScroll, { passive: true });
  box.addEventListener("touchend", onEnd, { passive: true });
  box.addEventListener("touchcancel", onEnd, { passive: true });
  return () => {
    box.removeEventListener("touchstart", onStart);
    box.removeEventListener("scroll", onScroll);
    box.removeEventListener("touchend", onEnd);
    box.removeEventListener("touchcancel", onEnd);
    clear();
  };
}
