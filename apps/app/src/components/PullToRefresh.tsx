// Pull to refresh, and the stretch at the bottom, for the shell's scroll
// (lib/pull.ts has the rules). Some buttons can be left in a state that only
// a fresh load clears (a payment that never answered, a choice waiting on a
// connection), so pulling down from the top of any screen asks the club's
// server again for everything on screen, sends what waits on this device, and
// draws the screen anew. Pulling up past the bottom only stretches the page
// and lets it spring back, as every iPhone list does.
//
// The page is moved with a CSS variable on the shell (`--pull`), straight
// from the touch, not through React: a drag is not a render. The ring that
// fills as you pull is `.ptr`, drawn here.
import { useEffect, useRef, useState, type RefObject } from "react";
import { appleTouch, holdsInput } from "../lib/pull.ts";

type Options = {
  /** The shell: the variables and `data-pull` are set on it. */
  shell: RefObject<HTMLElement | null>;
  /** What scrolls: the content's own box, or on the side layout the shell itself. */
  scroller: RefObject<HTMLElement | null>;
  /** The top bar, when it is fixed above the scroll: the ring appears under it. */
  head: RefObject<HTMLElement | null>;
  /** On the side layout the head scrolls with the page, so the ring is at the screen's top. */
  side: boolean;
  /** Off while a screen has the page to itself (the camera, a dialog's backdrop). */
  enabled: boolean;
  refresh: () => Promise<unknown>;
  /** The screen's own box, and how to draw it anew once refreshed: skipped while it holds unsent words or a chosen file. */
  page: RefObject<HTMLElement | null>;
  redraw: () => void;
  /** Told when a refresh starts and ends (the screen-reader status line). */
  onBusy: (busy: boolean) => void;
};

/** The whole of it, for the shell to load only on a touch screen: the gesture, the ring, and the status line. */
export default function PullToRefresh(props: Omit<Options, "onBusy"> & { label: string }) {
  const [refreshing, setRefreshing] = useState(false);
  usePullToRefresh({ ...props, onBusy: setRefreshing });
  return <PullRing refreshing={refreshing} label={props.label} />;
}

function usePullToRefresh({ shell, scroller, head, side, enabled, refresh: refetch, page, redraw, onBusy }: Options) {
  // The latest values, read by the listeners (they are attached once per element).
  // Everything is asked for again; then the screen is drawn anew, but never over a post's draft, a reply being typed
  // or a chosen photo (lib/pull.ts holdsInput): those would be thrown away.
  const refresh = async () => {
    await refetch();
    if (!holdsInput(page.current, document.activeElement)) redraw();
  };
  const latest = useRef({ refresh, side, onBusy });
  latest.current = { refresh, side, onBusy };

  useEffect(() => {
    const root = shell.current;
    const box = scroller.current;
    // Only a touch screen pulls, and its code comes when there is one.
    if (!root || !box || !enabled || !("ontouchstart" in window)) return;
    let off: (() => void) | null = null;
    let gone = false;
    // Apple touch screens keep the system's own scrolling and bounce (lib/pull-native.ts); elsewhere the pull is drawn.
    const apple = appleTouch(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
    void (apple ? import("../lib/pull-native.ts").then((m) => m.attachNativePull) : import("../lib/pull-gesture.ts").then((m) => m.attachPull)).then((attach) => {
      if (!gone) off = attach({ root, box, head, latest });
    });
    return () => {
      gone = true;
      off?.();
    };
  }, [shell, scroller, head, enabled]);
}

/** The ring that fills as the page is pulled down, and turns while it refreshes (decorative), and the status line a screen reader hears. */
function PullRing({ refreshing, label }: { refreshing: boolean; label: string }) {
  return (
    <>
      <div className="ptr" aria-hidden="true">
        <svg className="ptr-ring" viewBox="0 0 24 24" width="28" height="28" fill="none" strokeWidth="2.5" strokeLinecap="round">
          <circle className="ptr-track" cx="12" cy="12" r="9" />
          <circle className="ptr-fill" cx="12" cy="12" r="9" pathLength="1" />
        </svg>
      </div>
      {/* The stretch past the bottom: a soft light along the edge that grows with it. */}
      <div className="ptr-glow" aria-hidden="true" />
      <p className="visually-hidden" role="status">{refreshing ? label : ""}</p>
    </>
  );
}
