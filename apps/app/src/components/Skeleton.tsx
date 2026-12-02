// Loading skeletons (docs/design/loading-states.md): the page's own layout in placeholder blocks while
// its data or its code is on the way, so the swap to the real page moves nothing.
// - PageSkeleton: a whole page (by the address, or by name), with the page's data-screen and data-state="loading".
// - Bones: part of a page that is already there (a list inside its card, a section still loading).
// Both stay invisible for SKELETON_DELAY (a quick load shows nothing), then fade in; a page says once,
// politely, that it is loading ("Loading…"), and every block is hidden from screen readers.
// Its own chunk, with its styles: pages import it; the shell and Home reach it through LazySkeleton.tsx.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useLocation } from "@tanstack/react-router";
import { useT, useWindowClass } from "../hooks.tsx";
import { SKELETON_DELAY } from "../lib/skeleton-timing.ts";
import { PAGES, pageFor, parseSpec, type PageName, type Piece, type SkeletonPage } from "../lib/skeleton-pages.ts";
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

// Skeletons on screen now, and when the last one went: a skeleton that takes over from one the person can see (the
// router's, while the page's code came, then the page's own while its data comes) shows at once, never blinking out.
let seen = 0;
let gone = 0;

/** A page's blocks for this window: its wider sizes from a tablet up. */
function useSizes(p: SkeletonPage | null): SkeletonPage | null {
  const compact = useWindowClass() === "compact";
  return p && !compact && p.wide ? { ...p, ...p.wide } : p;
}

/** True once SKELETON_DELAY has passed (at once with `now`: whoever shows it has waited already, or one is up). */
function useShown(now?: boolean): boolean {
  const [on, setOn] = useState(() => !!now || seen > 0 || Date.now() - gone < 100);
  useEffect(() => {
    if (!on) {
      const id = setTimeout(() => setOn(true), SKELETON_DELAY);
      return () => clearTimeout(id);
    }
    seen++;
    return () => {
      seen--;
      gone = Date.now();
    };
  }, [on]);
  return on;
}

/**
 * A whole page while it loads: `name`, or the page at the address. `now`: no delay (the router's pending
 * screen, which shows only after its own wait).
 */
export function PageSkeleton({ name, now }: { name?: PageName; now?: boolean }) {
  const t = useT();
  const pathname = useLocation({ select: (l) => l.pathname });
  const on = useShown(now);
  const p = useSizes(name ? PAGES[name] : pageFor(pathname));
  if (!p) return null;
  return (
    <div className={`screen sk ${p.cls}`} data-screen={p.screen} data-state="loading" data-open={p.open} aria-busy="true" data-wait={on ? undefined : ""}>
      <p className="visually-hidden" role="status">{on ? t("loading") : ""}</p>
      <div className="sk-part" aria-hidden="true">
        {parseSpec(`${p.head} ${p.body}`).map(draw)}
      </div>
    </div>
  );
}

/** Part of a page while it loads: a spec, or a page's body by name. In place, no announcement (the page is there). */
export function Bones({ spec, page }: { spec?: string; page?: PageName }) {
  const on = useShown();
  const p = useSizes(page ? PAGES[page] : null);
  return (
    <div className="sk-part" aria-hidden="true" data-wait={on ? undefined : ""}>
      {parseSpec(spec ?? p?.body ?? "").map(draw)}
    </div>
  );
}

export default PageSkeleton;
