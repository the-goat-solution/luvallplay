// A product's photos on its card: the window takes the first photo's own shape (no
// cropping; the others sit inside it, so swiping never changes the card's height), a swipe moves between photos, a tap opens it full screen
// (PhotoViewer). The API sends the photos as addresses only, so the shape is
// measured when the first photo loads and kept for the session; until then the
// window is square, so the page below it moves at most once. A photo that
// can't load shows a plain "Photo unavailable" box, not the broken-image icon.
import { useRef, useState } from "react";
import { Icon } from "../../components/Icon.tsx";

const shapes = new Map<string, number>();

export function ProductPhotos({ images, alt, label, missing, onOpen }: { images: string[]; alt: (i: number) => string; label: (i: number) => string; missing: string; onOpen: (i: number) => void }) {
  const [, measured] = useState(0);
  const [i, setI] = useState(0);
  const [broken, setBroken] = useState<ReadonlySet<number>>(new Set());
  const strip = useRef<HTMLDivElement>(null);
  const known = (n: number) => shapes.get(images[n] ?? "") ?? null;
  const record = (n: number, el: HTMLImageElement) => {
    if (!el.naturalWidth || !el.naturalHeight || shapes.has(images[n])) return;
    shapes.set(images[n], el.naturalWidth / el.naturalHeight);
    measured((k) => k + 1);
  };
  return (
    <div className="product-photos-frame">
      <div
        ref={strip}
        className="product-photos"
        style={{ aspectRatio: known(0) ?? 1 }}
        onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
      >
        {images.map((u, n) => (
          <button key={u} type="button" className="product-photo" onClick={() => onOpen(n)} aria-label={label(n)}>
            {broken.has(n) ? (
              <span className="photo-missing" role="img" aria-label={`${alt(n)}: ${missing}`}>{missing}</span>
            ) : (
              <img
                ref={(el) => { if (el?.complete) record(n, el); }}
                src={u}
                alt={alt(n)}
                loading={n === 0 ? "eager" : "lazy"}
                decoding="async"
                onLoad={(e) => record(n, e.currentTarget)}
                onError={() => setBroken((b) => new Set(b).add(n))}
              />
            )}
            <span className="photo-expand" aria-hidden="true"><Icon name="expand" size={16} /></span>
          </button>
        ))}
      </div>
      {images.length > 1 && <p className="photo-count" aria-hidden="true">{i + 1} / {images.length}</p>}
    </div>
  );
}
