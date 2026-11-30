// The touch handling of the pull gestures (components/PullToRefresh.tsx loads
// this only on a device with a touch screen, so the first screen's code
// carries none of it). The rules and numbers are lib/pull.ts.
import { PULL_LIMIT_TOP, PULL_SLACK, PULL_TRIGGER, REFRESH_MIN_MS, mayPull, pullEdge, pullProgress, rubber, stretch } from "./pull.ts";

export type Gesture = {
  root: HTMLElement;
  box: HTMLElement;
  head: { current: HTMLElement | null };
  latest: { current: { refresh: () => Promise<unknown>; side: boolean; onBusy: (busy: boolean) => void } };
};

/** Listens for pulls on `box`; the page is moved by `--pull` on `root`. Returns what takes it away. */
export function attachPull({ root, box, head, latest }: Gesture): () => void {
    let startY = 0;
    let startX = 0;
    let edge: "top" | "bottom" | null = null;
    let tracking = false;
    let busy = false;

    const set = (distance: number, progress = 0) => {
      root.style.setProperty("--pull", `${distance}px`);
      root.style.setProperty("--ptr", String(progress));
      if (distance >= 0) root.style.setProperty("--pull-n", "0");
    };
    const release = () => {
      root.setAttribute("data-pull-release", "");
      set(0);
      const done = () => {
        root.removeAttribute("data-pull-release");
        root.removeAttribute("data-pull");
        root.style.removeProperty("--pull");
        root.style.removeProperty("--ptr");
        root.style.removeProperty("--pull-n");
      };
      // After the spring back (CSS), with a fallback should no transition run (reduced motion).
      const timer = window.setTimeout(done, 420);
      root.addEventListener("transitionend", () => { window.clearTimeout(timer); done(); }, { once: true });
    };

    const onStart = (e: TouchEvent) => {
      tracking = false;
      edge = null;
      if (busy || e.touches.length !== 1 || !mayPull(e.target instanceof Element ? e.target : null)) return;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      tracking = true;
      root.removeAttribute("data-pull-release");
    };

    const onMove = (e: TouchEvent) => {
      if (!tracking || busy) return;
      const t = e.touches[0];
      const dy = t.clientY - startY;
      if (edge === null) {
        // Told from a scroll or a sideways swipe only once the finger has gone a little way.
        if (Math.abs(t.clientX - startX) > Math.abs(dy) && Math.abs(dy) < 24) { tracking = false; return; }
        if (Math.abs(dy) < PULL_SLACK) return;
        edge = pullEdge(box, dy);
        if (!edge) { tracking = false; return; }
        // The ring sits under the fixed top bar, or at the screen's top where the head scrolls with the page.
        const top = latest.current.side ? 0 : (head.current?.getBoundingClientRect().bottom ?? 0);
        root.style.setProperty("--ptr-top", `${top}px`);
        root.setAttribute("data-pull", edge);
        startY = t.clientY - (dy > 0 ? PULL_SLACK : -PULL_SLACK);
        return;
      }
      // Back toward where it began, or the page has scrolled off its end: not a pull now, so the page scrolls
      // as it would, and a pull that starts again later starts from here.
      const moved = t.clientY - startY;
      if ((edge === "top" ? moved <= 0 : moved >= 0) || pullEdge(box, edge === "top" ? 1 : -1) !== edge) {
        set(0);
        root.removeAttribute("data-pull-ready");
        startY = t.clientY;
        return;
      }
      if (e.cancelable) e.preventDefault();
      if (edge === "top") {
        const d = rubber(moved, PULL_LIMIT_TOP);
        const { progress, ready } = pullProgress(d);
        set(d, progress);
        root.toggleAttribute("data-pull-ready", ready);
      } else {
        const lift = stretch(-moved, box.clientHeight);
        set(-lift);
        // How far it is stretched, 0 to 1, for the glow along the bottom edge.
        root.style.setProperty("--pull-n", String(Math.min(1, lift / 90)));
      }
    };

    const onEnd = async () => {
      const was = edge;
      tracking = false;
      edge = null;
      if (!was) return;
      const d = parseFloat(root.style.getPropertyValue("--pull")) || 0;
      root.removeAttribute("data-pull-ready");
      if (was === "top" && pullProgress(d).ready) {
        busy = true;
        latest.current.onBusy(true);
        // Held a little under the trigger while it works.
        root.setAttribute("data-pull", "refreshing");
        root.setAttribute("data-pull-release", "");
        set(PULL_TRIGGER * 0.72, 1);
        const started = Date.now();
        try {
          await latest.current.refresh();
        } catch {
          // A refresh that couldn't reach the server shows what was there (the offline notice says why).
        }
        await new Promise((r) => window.setTimeout(r, Math.max(0, REFRESH_MIN_MS - (Date.now() - started))));
        busy = false;
        latest.current.onBusy(false);
        release();
      } else {
        release();
      }
    };

    // touchmove must be able to cancel the browser's own scroll, so it isn't passive.
    box.addEventListener("touchstart", onStart, { passive: true });
    box.addEventListener("touchmove", onMove, { passive: false });
    box.addEventListener("touchend", onEnd);
    box.addEventListener("touchcancel", onEnd);
    return () => {
      box.removeEventListener("touchstart", onStart);
      box.removeEventListener("touchmove", onMove);
      box.removeEventListener("touchend", onEnd);
      box.removeEventListener("touchcancel", onEnd);
      for (const a of ["data-pull", "data-pull-ready", "data-pull-release"]) root.removeAttribute(a);
      for (const v of ["--pull", "--ptr", "--pull-n"]) root.style.removeProperty(v);
    };
}
