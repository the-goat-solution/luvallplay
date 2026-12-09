// A photo full screen, shared by the club shop (screens/shop/ShopSection.tsx)
// and the club feed (screens/social/PostPhoto.tsx; the website's
// PhotoViewer): swipe or ‹ › between photos, Escape or ✕ to close, pinch or
// double-tap to zoom (and a zoom button, for those who can't pinch), swipe
// down to close. A native modal <dialog> (components/Dialog.tsx), so focus
// stays in it and returns to the photo that opened it. Loaded when a photo is
// opened (each screen lazy-loads it), not with the screen that shows the photo.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Dialog } from "./Dialog.tsx";
import { Icon } from "./Icon.tsx";
import "../styles/photo-viewer.css";

type Key = "close" | "shop_photo_failed" | "shop_prev_photo" | "shop_next_photo" | "shop_zoom_in" | "shop_zoom_out";
type View = { s: number; x: number; y: number };
const FLAT: View = { s: 1, x: 0, y: 0 };
const MAX = 5;
const DOUBLE_TAP = 2.5;
/** Pulled this far down (px) and let go: closes. */
const CLOSE_PULL = 110;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** One photo: pinch, double-tap, pan when zoomed, pull down to close when not. */
function ZoomPane({ src, alt, missing, active, kick, onClose, onZoomed }: { src: string; alt: string; missing: string; active: boolean; kick: number; onClose: () => void; onZoomed: (zoomed: boolean) => void }) {
  const pane = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [view, setView] = useState<View>(FLAT);
  const [pull, setPull] = useState(0);
  const [live, setLive] = useState(false);
  const [failed, setFailed] = useState(false);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; v0: View; m0: { x: number; y: number } } | null>(null);
  const one = useRef<{ sx: number; sy: number; v0: View; axis: "v" | "h" | null; moved: boolean } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const shown = useRef(view);
  shown.current = view;

  /** Keep the photo's edges from leaving the pane. */
  const fit = (v: View): View => {
    const p = pane.current;
    const i = img.current;
    if (!p || !i || v.s <= 1) return FLAT;
    const mx = Math.max(0, (i.offsetWidth * v.s - p.clientWidth) / 2);
    const my = Math.max(0, (i.offsetHeight * v.s - p.clientHeight) / 2);
    return { s: v.s, x: clamp(v.x, -mx, mx), y: clamp(v.y, -my, my) };
  };
  const put = (v: View) => {
    const next = fit(v);
    shown.current = next; // at once, so a resize in the same moment re-fits this, not the view before it
    setView(next);
    onZoomed(next.s > 1);
  };
  /** Relative to the pane's centre (the photo scales about it). */
  const rel = (x: number, y: number) => {
    const r = pane.current!.getBoundingClientRect();
    return { x: x - (r.left + r.width / 2), y: y - (r.top + r.height / 2) };
  };
  const toggle = (at: { x: number; y: number }) => {
    const v = shown.current;
    put(v.s > 1 ? FLAT : { s: DOUBLE_TAP, x: at.x * (1 - DOUBLE_TAP), y: at.y * (1 - DOUBLE_TAP) });
  };

  // The window turned or resized: the zoomed photo is kept within its edges again (or back to fit).
  useEffect(() => {
    const p = pane.current;
    if (!p || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (shown.current.s > 1) put(shown.current); });
    ro.observe(p);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Another photo came into view: this one goes back to fit.
  useEffect(() => {
    if (!active && shown.current.s !== 1) put(FLAT);
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  // The zoom button (and + / −): zoom about the centre.
  const firstKick = useRef(kick);
  useEffect(() => {
    if (active && kick !== firstKick.current) toggle({ x: 0, y: 0 });
    firstKick.current = kick;
  }, [kick]); // eslint-disable-line react-hooks/exhaustive-deps

  const down = (e: ReactPointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture(e.pointerId);
    setLive(true);
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      pinch.current = { d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), v0: shown.current, m0: rel((a.x + b.x) / 2, (a.y + b.y) / 2) };
      one.current = null;
      setPull(0);
    } else if (pts.current.size === 1) {
      one.current = { sx: e.clientX, sy: e.clientY, v0: shown.current, axis: null, moved: false };
    }
  };
  const move = (e: ReactPointerEvent) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p && pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()];
      const s = clamp((p.v0.s * Math.hypot(a.x - b.x, a.y - b.y)) / p.d0, 1, MAX);
      const m = rel((a.x + b.x) / 2, (a.y + b.y) / 2);
      put({ s, x: m.x - (p.m0.x - p.v0.x) * (s / p.v0.s), y: m.y - (p.m0.y - p.v0.y) * (s / p.v0.s) });
      return;
    }
    const o = one.current;
    if (!o) return;
    const dx = e.clientX - o.sx;
    const dy = e.clientY - o.sy;
    if (!o.moved && Math.hypot(dx, dy) > 8) {
      o.moved = true;
      o.axis = Math.abs(dy) > Math.abs(dx) ? "v" : "h";
    }
    if (!o.moved) return;
    if (o.v0.s > 1) put({ s: o.v0.s, x: o.v0.x + dx, y: o.v0.y + dy });
    else if (o.axis === "v") setPull(dy);
  };
  const up = (e: ReactPointerEvent) => {
    const had = pts.current.delete(e.pointerId);
    if (!had) return;
    if (pinch.current && pts.current.size < 2) {
      pinch.current = null;
      const rest = [...pts.current.values()][0];
      one.current = rest ? { sx: rest.x, sy: rest.y, v0: shown.current, axis: null, moved: true } : null;
      if (shown.current.s < 1.05) put(FLAT);
    }
    if (pts.current.size > 0) return;
    setLive(false);
    const o = one.current;
    one.current = null;
    if (!o) return;
    if (o.axis === "v" && o.v0.s <= 1) {
      if (Math.abs(pull) > CLOSE_PULL && e.type === "pointerup") onClose();
      else setPull(0);
      return;
    }
    if (!o.moved && e.type === "pointerup") {
      const now = e.timeStamp;
      const last = lastTap.current;
      if (last && now - last.t < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 32) {
        lastTap.current = null;
        toggle(rel(e.clientX, e.clientY));
      } else {
        lastTap.current = { t: now, x: e.clientX, y: e.clientY };
      }
    }
  };

  const zoomed = view.s > 1;
  return (
    <div
      ref={pane}
      className="viewer-slide"
      data-zoomed={zoomed || undefined}
      data-live={live || undefined}
      aria-hidden={!active}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {failed ? (
        <p className="viewer-missing" role="img" aria-label={`${alt}: ${missing}`}>{missing}</p>
      ) : (
      <img
        ref={img}
        src={src}
        alt={alt}
        draggable={false}
        onError={() => setFailed(true)}
        style={{
          transform: `translate3d(${view.x}px, ${view.y + pull}px, 0) scale(${view.s})`,
          opacity: pull ? Math.max(0.35, 1 - Math.abs(pull) / 320) : 1,
        }}
      />
      )}
    </div>
  );
}

export function PhotoViewer({ images, start, alt, onClose, t }: { images: string[]; start: number; alt: (i: number) => string; onClose: () => void; t: (k: Key) => string }) {
  const [i, setI] = useState(start);
  const [zoomed, setZoomed] = useState(false);
  const [kick, setKick] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const many = images.length > 1;
  const go = (n: number) => {
    const next = (n + images.length) % images.length;
    setI(next);
    setZoomed(false); // the photo we leave goes back to fit (its pane resets on losing focus), so the zoom button and keys start from fit
    strip.current?.scrollTo({ left: next * strip.current.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  useEffect(() => {
    strip.current?.scrollTo({ left: start * strip.current.clientWidth });
  }, [start]);
  // Arrow keys between photos, + / − / 0 to zoom (focus is always in the dialog).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (many && e.key === "ArrowRight") { e.preventDefault(); go(i + 1); }
      else if (many && e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); }
      else if ((e.key === "+" || e.key === "=") && !zoomed) setKick((k) => k + 1);
      else if ((e.key === "-" || e.key === "0") && zoomed) setKick((k) => k + 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  return (
    <Dialog label={alt(i)} onClose={onClose} className="photo-viewer">
      <div
        ref={strip}
        className="viewer-strip"
        onScroll={(e) => {
          const n = Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth));
          if (n !== i) { setI(n); setZoomed(false); }
        }}
        aria-roledescription={many ? "carousel" : undefined}
      >
        {images.map((src, n) => (
          <ZoomPane key={src} src={src} alt={alt(n)} missing={t("shop_photo_failed")} active={n === i} kick={kick} onClose={onClose} onZoomed={(z) => n === i && setZoomed(z)} />
        ))}
      </div>
      <button type="button" className="icon-button viewer-close" onClick={onClose} aria-label={t("close")}>
        <Icon name="close" size={22} />
      </button>
      <button type="button" className="icon-button viewer-zoom" onClick={() => setKick((k) => k + 1)} aria-label={t(zoomed ? "shop_zoom_out" : "shop_zoom_in")}>
        <Icon name={zoomed ? "zoomOut" : "zoomIn"} size={22} />
      </button>
      {many && (
        <>
          <button type="button" className="icon-button viewer-nav viewer-prev" onClick={() => go(i - 1)} aria-label={t("shop_prev_photo")}>
            <Icon name="chevronLeft" size={24} />
          </button>
          <button type="button" className="icon-button viewer-nav viewer-next" onClick={() => go(i + 1)} aria-label={t("shop_next_photo")}>
            <Icon name="chevronRight" size={24} />
          </button>
          <p className="viewer-count" aria-live="polite">{i + 1} / {images.length}</p>
        </>
      )}
    </Dialog>
  );
}
