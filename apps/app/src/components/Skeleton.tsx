// Loading skeletons (docs/design/loading-states.md): the page's own layout in placeholder blocks while
// its data or its code is on the way, so the swap to the real page moves nothing.
// - PageSkeleton: a whole page (by the address, or by name), with the page's data-screen and data-state="loading".
// - Bones: part of a page that is already there (a list inside its card, a section still loading).
// Both stay invisible for SKELETON_DELAY (a quick load shows nothing), then fade in; a page says once,
// politely, that it is loading ("Loading…"), and every block is hidden from screen readers.
// Its own chunk, with its styles: pages import it; the router and Home reach it through LazySkeleton.tsx.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useLocation } from "@tanstack/react-router";
import { useT, useWindowClass } from "../hooks.tsx";
import { clock, HANDOVER, SKELETON_DELAY, skeletonStart } from "../lib/skeleton-timing.ts";
import { Stage } from "./Stage.tsx";
import { navV2Enabled } from "../lib/nav-flag.ts";
import { asV2, PAGES, pageFor, parseSpec, type PageName, type Piece, type SkeletonPage } from "../lib/skeleton-pages.ts";
import "../styles/skeleton.css";

// Text lines of a few lengths, so a block of text doesn't read as a table.
const WIDTHS = [92, 76, 84, 58, 88, 66];

/** A line of text as tall as the line it stands in for (inside an h1, a p, …). */
function Line({ w }: { w: number }) {
  return <span className="skeleton sk-line" style={{ width: `${w}%` }} />;
}

const block = (style: CSSProperties, cls = "", key?: number) => <div key={key} className={`skeleton ${cls}`} style={style} />;

function rows(n: number) {
  return Array.from({ length: n }, (_, i) => (
    <div key={i} className="sk-row">
      <span className="skeleton sk-dot" style={{ width: 40, height: 40 }} />
      <div>
        <Line w={WIDTHS[i % 6] - 30} />
        <Line w={WIDTHS[(i + 3) % 6]} />
      </div>
    </div>
  ));
}

function draw(p: Piece, i: number): ReactNode {
  const n = p.n;
  switch (p.k) {
    case "box":
    case "grid":
    case "col":
      return <div key={i} className={p.cls}>{p.kids?.map(draw)}</div>;
    case "T":
      return <h1 key={i} className={p.cls}><Line w={55} /></h1>;
    case "t":
      return <h1 key={i} className={`page-title ${p.cls}`}><Line w={40} /></h1>;
    case "H":
      return <h2 key={i} className={p.cls || "section-title"}><Line w={34} /></h2>;
    case "P":
      return <p key={i} className={`muted ${p.cls}`}>{Array.from({ length: n || 1 }, (_, j) => <Line key={j} w={WIDTHS[(i + j) % 6]} />)}</p>;
    case "C":
      return (
        <div key={i} className={`card stack sk-card ${p.cls}`} style={{ height: n }}>
          <Line w={36} />
          {/* A tall card reads as a list (play days, posts, products); a short one as a few lines. */}
          {n > 300 ? rows(Math.floor((n - 60) / 64)) : n > 90 && <p><Line w={90} />{n > 130 && <Line w={68} />}</p>}
        </div>
      );
    case "R":
      return <div key={i} className={`card stack sk-rows ${p.cls}`}>{rows(n)}</div>;
    case "r":
      return <div key={i} className={`sk-rows ${p.cls}`}>{rows(n)}</div>;
    case "B":
      return block({ height: n }, p.cls, i);
    case "O":
      return block({ width: n, height: n }, `sk-dot ${p.cls}`, i);
    case "K":
      return <div key={i} className={`sk-chips ${p.cls}`}>{Array.from({ length: n }, (_, j) => block({ width: `${4 + ((i + j) % 3)}rem` }, "", j))}</div>;
    case "G":
      return <div key={i} className={`sk-grid ${p.cls}`}>{Array.from({ length: n }, (_, j) => block({}, "", j))}</div>;
    case "S":
      return <div key={i} className={`stats ${p.cls}`}>{Array.from({ length: n }, (_, j) => block({ height: 79 }, "sk-stat", j))}</div>;
    case "X":
      return (
        <div key={i} className={`sk-hero ${p.cls}`} style={{ height: n }}>
          <Line w={30} />
          <h1><Line w={62} /></h1>
          <Line w={48} />
          {n >= 220 && <div className="sk-chips">{[6, 5.5, 7.5].map((w) => block({ width: `${w}rem` }, "", w))}</div>}
        </div>
      );
  }
  return null;
}

/** A page's blocks for this window: its wider sizes from a tablet up, its narrower ones on the smallest phones. */
function useSizes(p: SkeletonPage | null): SkeletonPage | null {
  const compact = useWindowClass() === "compact";
  if (!p) return null;
  if (!compact && p.wide) return { ...p, ...p.wide };
  return compact && p.narrow && window.innerWidth < 360 ? { ...p, ...p.narrow } : p;
}

/**
 * Whether a skeleton shows yet, and whether it says so. It waits SKELETON_DELAY unseen, counted from when the first of
 * a chain of unseen ones started (one replaced within HANDOVER hands its start on: a chain doesn't wait 300 ms each);
 * it shows at once with `now` (whoever shows it has waited already) or when it takes over from one the person can
 * see. It says "Loading…" once it shows, unless it took over (the one before said it).
 */
function useShown(now?: boolean): { on: boolean; say: boolean } {
  const [first] = useState(() => skeletonStart(Date.now(), now));
  const [on, setOn] = useState(first.on);
  const [say, setSay] = useState(false);
  useEffect(() => {
    if (on) {
      if (!first.took) setSay(true);
      // The first one seen starts the minimum; one that takes over carries it on.
      if (!clock.shown++ && Date.now() - clock.shownGone >= HANDOVER) clock.shownFrom = Date.now();
      return () => {
        clock.shown--;
        clock.shownGone = Date.now();
      };
    }
    if (!clock.waiting++) clock.waitFrom = first.start;
    const id = setTimeout(() => setOn(true), first.start + SKELETON_DELAY - Date.now());
    return () => {
      clearTimeout(id);
      clock.waiting--;
      clock.waitGone = Date.now();
    };
  }, [on, first]);
  return { on, say };
}

/**
 * A whole page while it loads: `name`, or the page at the address. `now`: no delay (the router's pending screen,
 * which shows only after its own wait). The Arena's, the Leaderboard's and Vision's stand on their stage.
 */
export function PageSkeleton({ name, now }: { name?: PageName; now?: boolean }) {
  const t = useT();
  const pathname = useLocation({ select: (l) => l.pathname });
  const { on, say } = useShown(now);
  const v2 = navV2Enabled();
  const named = name ? PAGES[name] : null;
  const p = useSizes(name ? (v2 ? asV2(named) : named) : pageFor(pathname, v2));
  if (!p) return null;
  // The status stands outside the hidden, busy blocks, there and empty from the start, filled once: so it is said.
  const page = (
    <div className={`screen sk ${p.cls}`} data-screen={p.screen} data-state="loading" data-open={p.open}>
      <p className="visually-hidden" role="status">{say ? t("loading") : ""}</p>
      <div className="sk-part" aria-hidden="true" aria-busy="true" data-wait={on ? undefined : ""}>
        {parseSpec(`${p.head} ${p.body}`).map(draw)}
      </div>
    </div>
  );
  return p.stage ? <Stage>{page}</Stage> : page;
}

/** Part of a page while it loads: a spec, or a page's body by name. In place, no announcement (the page is there). */
export function Bones({ spec, page }: { spec?: string; page?: PageName }) {
  const { on } = useShown();
  const p = useSizes(page ? PAGES[page] : null);
  return (
    <div className="sk-part" aria-hidden="true" data-wait={on ? undefined : ""}>
      {parseSpec(spec ?? p?.body ?? "").map(draw)}
    </div>
  );
}

export default PageSkeleton;
