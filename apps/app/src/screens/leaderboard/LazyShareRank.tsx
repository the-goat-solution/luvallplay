// What the Leaderboard and the Player tab import for "Share" on the person's
// rank: the share sheet's code (the drawing, Social's posting) is fetched only
// when it is opened.
import { lazy, Suspense } from "react";

const ShareRank = lazy(() => import("./ShareRank.tsx").then((m) => ({ default: m.ShareRank })));

export function LazyShareRank({ id, onClose }: { id: number; onClose: () => void }) {
  return (
    <Suspense fallback={<div className="share-rank-wait" aria-busy="true" />}>
      <ShareRank id={id} onClose={onClose} />
    </Suspense>
  );
}
