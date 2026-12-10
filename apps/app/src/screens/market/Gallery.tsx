// A listing's photos (Marketplace v2: up to ten): one fills the frame, a swipe or the ‹ › buttons move to the
// next, a counter says where you are ("3 / 10"), and with more than one a row of small pictures below jumps
// straight to any of them. A tap opens the photo full screen (components/PhotoViewer.tsx, fetched then: pinch,
// double-tap, wheel and + / − to zoom, drag to move, arrows between photos, Escape to close, focus kept in it and
// put back on the photo that opened it), at the full-size address the API gives.
// - The frame is square, the photo shown whole inside it is never cropped away from the buyer: object-fit
//   contain on a sunken ground, so a tall photo of a racquet and a wide one of a bag both show all of the item.
// - A photo that can't load says "Photo unavailable", not the broken-image icon.
// - A seller's photo still waiting for its check is shown to them dimmed, with the words.
import { lazy, Suspense, useRef, useState } from "react";
import { Icon } from "../../components/Icon.tsx";
import { useT } from "../../hooks.tsx";
import { safePhoto, type Listing, type MarketT } from "./logic.ts";

const PhotoViewer = lazy(() => import("../../components/PhotoViewer.tsx").then((m) => ({ default: m.PhotoViewer })));

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Gallery({ listing, t }: { listing: Listing; t: MarketT }) {
  const app = useT(null);
  const photos = listing.photos.filter((p) => p.state !== "gone" && safePhoto(p.url));
  const [i, setI] = useState(0);
  const [viewing, setViewing] = useState<number | null>(null);
  const [broken, setBroken] = useState<ReadonlySet<number>>(new Set());
  const strip = useRef<HTMLDivElement>(null);
  const thumbs = useRef<HTMLUListElement>(null);

  if (photos.length === 0) {
    return (
      <div className="market-photos-none" role="img" aria-label={t("photos_none")}>
        <Icon name="image" size={40} />
      </div>
    );
  }
  const many = photos.length > 1;
  const alt = (n: number) => t("photo_of", { n: n + 1, total: photos.length });
  const go = (n: number) => {
    const next = Math.max(0, Math.min(photos.length - 1, n));
    const el = strip.current;
    if (el) el.scrollTo({ left: next * el.clientWidth, behavior: reduced() ? "auto" : "smooth" });
    setI(next);
  };
  const seen = (n: number) => {
    setI(n);
    // The small picture of the photo in view stays in sight in its own row (never scrolling the page).
    const row = thumbs.current;
    const thumb = row?.children[n] as HTMLElement | undefined;
    if (row && thumb) row.scrollTo({ left: thumb.offsetLeft - (row.clientWidth - thumb.offsetWidth) / 2, behavior: reduced() ? "auto" : "smooth" });
  };

  return (
    <div className="stack-tight market-gallery" data-testid="market-gallery" data-photos={photos.length}>
      <div className="market-gallery-frame">
        <div
          ref={strip}
          className="market-photos"
          role="group"
          aria-roledescription={many ? "carousel" : undefined}
          aria-label={t("photos_label")}
          onScroll={(e) => {
            const n = Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth));
            if (n !== i && n >= 0 && n < photos.length) seen(n);
          }}
        >
          {photos.map((p, n) => (
            <button key={p.position} type="button" className={`market-photo-slide${p.state === "approved" ? "" : " market-photo-waiting"}`} onClick={() => setViewing(n)} aria-label={t("photo_open", { n: n + 1, total: photos.length })} data-photo={n}>
              {broken.has(n) ? (
                <span className="photo-missing" role="img" aria-label={`${alt(n)}: ${app("shop_photo_failed")}`}>{app("shop_photo_failed")}</span>
              ) : (
                <img
                  src={safePhoto(p.url) as string}
                  alt={alt(n)}
                  width={p.width ?? undefined}
                  height={p.height ?? undefined}
                  loading={n === 0 ? "eager" : "lazy"}
                  decoding="async"
                  onError={() => setBroken((b) => new Set(b).add(n))}
                />
              )}
              {p.state !== "approved" && <span className="market-photo-note small">{t("form_photo_review")}</span>}
            </button>
          ))}
        </div>
        <span className="market-gallery-expand" aria-hidden="true"><Icon name="expand" size={16} /></span>
        {many && (
          <>
            <button type="button" className="icon-button market-gallery-nav market-gallery-prev" onClick={() => go(i - 1)} disabled={i === 0} aria-label={app("shop_prev_photo")}>
              <Icon name="chevronLeft" size={22} />
            </button>
            <button type="button" className="icon-button market-gallery-nav market-gallery-next" onClick={() => go(i + 1)} disabled={i === photos.length - 1} aria-label={app("shop_next_photo")}>
              <Icon name="chevronRight" size={22} />
            </button>
            <p className="market-gallery-count" aria-live="polite" data-testid="gallery-count">
              <span aria-hidden="true">{i + 1} / {photos.length}</span>
              <span className="visually-hidden">{alt(i)}</span>
            </p>
          </>
        )}
      </div>
      {many && (
        <ul className="market-thumbs" ref={thumbs} aria-label={t("photos_all")}>
          {photos.map((p, n) => (
            <li key={p.position}>
              <button type="button" className="market-thumb" aria-current={n === i ? "true" : undefined} aria-label={t("photo_show", { n: n + 1, total: photos.length })} onClick={() => go(n)}>
                {broken.has(n) ? <Icon name="image" size={18} /> : <img src={safePhoto(p.url) as string} alt="" loading="lazy" decoding="async" />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {viewing !== null && (
        <Suspense fallback={null}>
          <PhotoViewer
            images={photos.map((p) => safePhoto(p.url) as string)}
            start={viewing}
            alt={alt}
            onClose={() => setViewing(null)}
            t={app}
          />
        </Suspense>
      )}
    </div>
  );
}
