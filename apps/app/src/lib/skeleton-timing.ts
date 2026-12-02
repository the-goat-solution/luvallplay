// When a page shows its loading skeleton (docs/design/loading-states.md): a load quicker than
// SKELETON_DELAY shows nothing (the content simply appears), and a skeleton that did show stays at
// least SKELETON_MIN, so it never flashes up and away. Only a first load: a page that has data
// (from the device's saved copy or an earlier visit) shows it while it refreshes. On the first
// screen (Home uses it), so kept small.
import { useEffect, useReducer, useRef } from "react";

export const SKELETON_DELAY = 300;
export const SKELETON_MIN = 500;

/**
 * A load's phase for `loading` at `now`; `r` is the load's [started, ended] (0: not yet), kept between calls.
 * 1: show the skeleton (loading, or held until it has shown SKELETON_MIN). 2: the content, after a skeleton that
 * was seen. 0: the content (it was there, or came before a skeleton would show). The time a held skeleton may go
 * is r[2] (0: none held).
 */
export function skeletonPhase(r: number[], loading: boolean, now: number): 0 | 1 | 2 {
  if (loading) {
    if (!r[0] || r[1]) r.splice(0, 3, now, 0, 0);
    return 1;
  }
  if (r[0]) r[1] ||= now;
  // Seen: it showed from started + DELAY, so it stays to then + MIN.
  r[2] = r[1] - r[0] < SKELETON_DELAY ? 0 : r[0] + SKELETON_DELAY + SKELETON_MIN;
  return r[2] > now ? 1 : r[2] ? 2 : 0;
}

/** skeletonPhase for a page's first load (`loading`: no data yet), drawing again when a held skeleton may go. */
export function useSkeleton(loading: boolean): 0 | 1 | 2 {
  const r = useRef([0, 0, 0]).current;
  const [, wake] = useReducer((n: number) => n + 1, 0);
  const phase = skeletonPhase(r, loading, Date.now());
  const until = phase === 1 ? r[2] : 0;
  useEffect(() => {
    if (!until) return;
    const id = setTimeout(wake, until - Date.now());
    return () => clearTimeout(id);
  }, [until]);
  return phase;
}
