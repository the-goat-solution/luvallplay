// A post's photos when there are several (PostCard.tsx loads this only then,
// as its own chunk): one at a time in a window the first photo's shape (kept
// between 4:5 and 16:9, post-photos.ts carouselRatio), so swiping never
// changes the post's height and nothing below moves while photos load. Each
// photo fits the window whole (no cropping). Swipe, the ‹ › buttons, or the
// arrow keys (Home and End too) move between them; "2 / 5" and the dots say
// where you are, and a screen reader hears "Photo 2 of 5" as it changes. A tap
// opens them full screen in the shared viewer (components/PhotoViewer.tsx),
// at that photo. Only the photo in view can be tabbed to, so the post's other
// buttons are a tab away. Photos after the first load as they come near.
import { lazy, Suspense, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Icon } from "../../components/Icon.tsx";
import { useT } from "../../hooks.tsx";
import { carouselRatio, slideAt } from "./post-photos.ts";
import { useSocialT } from "./words.ts";
import "../../styles/post-carousel.css";

const PhotoViewer = lazy(() => import("../../components/PhotoViewer.tsx").then((m) => ({ default: m.PhotoViewer })));

export type CarouselPhoto = { url: string; width?: number | null; height?: number | null };

const reduced = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export default function PhotoCarousel({ photos, author }: { photos: CarouselPhoto[]; author: string }) {
  const { t } = useSocialT();
  const app = useT();
  const strip = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  // Where a ‹ ›, key or dot is taking the strip: the photos it slides past on the way are not "in view".
  const heading = useRef<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [broken, setBroken] = useState<ReadonlySet<number>>(new Set());
  const total = photos.length;
  const first = photos[0];
  const ratio = carouselRatio(first?.width, first?.height);
  const by = t("photo_by", { name: author });
  const altOf = (n: number) => `${by} (${t("carousel_slide", { n: n + 1, total })})`;

  /** Brings photo `n` into view; with `focus`, its button takes the focus (keys, and a ‹ › that reached an end). */
  const go = (n: number, focus = false) => {
    const el = strip.current;
    const to = Math.min(total - 1, Math.max(0, n));
    if (!el) return;
    const instant = reduced();
    heading.current = instant ? null : to;
    el.scrollTo({ left: to * el.clientWidth * (getComputedStyle(el).direction === "rtl" ? -1 : 1), behavior: instant ? "auto" : "smooth" });
    setI(to);
    if (focus) el.querySelectorAll<HTMLButtonElement>(".social-carousel-open")[to]?.focus({ preventScroll: true });
  };

  const onKey = (e: KeyboardEvent) => {
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? total - 1 : null;
    if (next === null || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    go(next, true);
  };

  const shape = { "--photo-ratio": ratio } as CSSProperties;
  return (
    <section className="social-carousel" aria-roledescription={t("carousel_role")} aria-label={t("carousel_label", { name: author })} onKeyDown={onKey}>
      <div className="social-carousel-window" style={shape}>
        <div
          ref={strip}
          className="social-carousel-strip"
          onScroll={(e) => {
            const n = slideAt(e.currentTarget.scrollLeft, e.currentTarget.clientWidth, total);
            if (heading.current !== null && n !== heading.current) return;
            heading.current = null;
            setI(n);
          }}
          // A finger on the strip takes over from a slide still under way.
          onPointerDown={() => (heading.current = null)}
          onTouchStart={() => (heading.current = null)}
        >
          {photos.map((p, n) => (
            <div key={p.url} className="social-carousel-slide" role="group" aria-roledescription={t("carousel_slide_role")} aria-label={t("carousel_slide", { n: n + 1, total })}>
              {broken.has(n) ? (
                <p className="photo-missing" role="img" aria-label={`${altOf(n)}: ${app("shop_photo_failed")}`}>{app("shop_photo_failed")}</p>
              ) : (
                <button
                  type="button"
                  className="social-carousel-open"
                  tabIndex={n === i ? 0 : -1}
                  aria-label={t("carousel_open", { n: n + 1, total })}
                  aria-haspopup="dialog"
                  onClick={() => setOpen(n)}
                >
                  <img
                    src={p.url}
                    alt=""
                    width={p.width ?? undefined}
                    height={p.height ?? undefined}
                    loading={n === 0 ? undefined : "lazy"}
                    decoding="async"
                    draggable={false}
                    onError={() => setBroken((b) => new Set(b).add(n))}
                  />
                </button>
              )}
            </div>
          ))}
        </div>
        <span className="photo-expand" aria-hidden="true"><Icon name="expand" size={16} /></span>
        <p className="photo-count social-carousel-count" aria-hidden="true">{i + 1} / {total}</p>
        <button type="button" className="icon-button social-carousel-step social-carousel-prev" aria-label={t("carousel_prev")} disabled={i === 0} onClick={() => go(i - 1, i - 1 === 0)}>
          <Icon name="chevronLeft" size={22} />
        </button>
        <button type="button" className="icon-button social-carousel-step social-carousel-next" aria-label={t("carousel_next")} disabled={i === total - 1} onClick={() => go(i + 1, i + 1 === total - 1)}>
          <Icon name="chevronRight" size={22} />
        </button>
      </div>
      <span className="social-carousel-dots" aria-hidden="true">
        {photos.map((p, n) => <span key={p.url} className="social-carousel-dot" data-on={n === i ? "" : undefined} />)}
      </span>
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">{t("carousel_slide", { n: i + 1, total })}</p>
      {open !== null && (
        <Suspense fallback={null}>
          <PhotoViewer images={photos.map((p) => p.url)} start={open} alt={altOf} onClose={() => setOpen(null)} t={app} />
        </Suspense>
      )}
    </section>
  );
}
