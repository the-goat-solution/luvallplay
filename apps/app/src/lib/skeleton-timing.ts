// When a page shows its loading skeleton (docs/design/loading-states.md): a load quicker than
// SKELETON_DELAY shows nothing (the content simply appears), and a skeleton that did show stays at
// least SKELETON_MIN from when it became visible, so it never flashes up and away. Only a first load:
// a page that has data (from the device's saved copy or an earlier visit) shows it while it refreshes.
// On the first screen (Home uses it), so kept small; components/Skeleton.tsx keeps `clock` up to date.
import { useEffect, useReducer, useRef } from "react";

export const SKELETON_DELAY = 300;
export const SKELETON_MIN = 500;
/** A skeleton that replaces one gone less than this ago carries on from it (a chain: the router's, then the page's). */
export const HANDOVER = 100;

/**
 * The skeletons on screen, shared by all of them, so that one that takes over from another carries on its timing:
 * `waiting`/`waitFrom`: those still unseen, and when the first of them started its wait; `shown`/`shownFrom`: those
 * visible, and when the first of them became visible; `waitGone`/`shownGone`: when the last of each went.
 */
export const clock = { waiting: 0, waitFrom: 0, waitGone: 0, shown: 0, shownFrom: 0, shownGone: 0 };

/** A skeleton is on screen, or was a moment ago. */
export const seenNow = (now: number, c = clock): boolean => c.shown > 0 || now - c.shownGone < HANDOVER;

/**
 * A page's phase at `now` while its first data loads (`loading`): 1, its skeleton (loading; or loaded while a
 * skeleton is visible that hasn't been up SKELETON_MIN: held); 2, its content, where a skeleton was seen (no
 * arrival slide); 0, its content (it was there, or came before any skeleton showed).
 */
export function skeletonPhase(loading: boolean, now: number, c = clock): 0 | 1 | 2 {
  if (loading) return 1;
  if (c.shown > 0) return c.shownFrom + SKELETON_MIN > now ? 1 : 2;
  return seenNow(now, c) ? 2 : 0;
}

/**
 * skeletonPhase for a page (`loading`: no data yet), drawing again when a held skeleton may go. Once its content
 * shows it stays (another skeleton elsewhere doesn't take it back); a page drawn just after a skeleton is 2 too.
 */
export function useSkeleton(loading: boolean): 0 | 1 | 2 {
  const s = useRef<{ done: boolean; after: boolean } | null>(null);
  s.current ??= { done: false, after: seenNow(Date.now()) };
  const r = s.current;
  const [, wake] = useReducer((n: number) => n + 1, 0);
  if (loading) r.done = false;
  const phase = r.done ? 0 : skeletonPhase(loading, Date.now());
  if (phase === 2) r.after = true;
  if (phase !== 1) r.done = true;
  const until = phase === 1 && !loading ? clock.shownFrom + SKELETON_MIN : 0;
  useEffect(() => {
    if (!until) return;
    const id = setTimeout(wake, until - Date.now());
    return () => clearTimeout(id);
  }, [until]);
  return phase || (r.after ? 2 : 0);
}

/**
 * A skeleton as it mounts at `now`: when its wait counts from (that of the chain of unseen ones it replaces, if one
 * went less than HANDOVER ago or is still there: a chain doesn't wait SKELETON_DELAY each), whether it took over
 * from one the person can see, and whether it shows at once (`now`, a take-over, or a wait already over).
 */
export function skeletonStart(t: number, now = false, c = clock): { start: number; took: boolean; on: boolean } {
  const start = (c.waiting > 0 || t - c.waitGone < HANDOVER) && c.waitFrom ? c.waitFrom : t;
  const took = seenNow(t, c);
  return { start, took, on: now || took || t - start >= SKELETON_DELAY };
}
