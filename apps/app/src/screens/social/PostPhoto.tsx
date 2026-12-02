// A post's photo in the club feed, on a post's own page and on a profile: at
// its own shape, never cropped, never taller than most of the screen (a tall
// photo is narrower instead), and its room kept before it loads (the post
// carries the photo's width and height). A tap opens it full screen in the
// same viewer as the club shop's photos (components/PhotoViewer.tsx), which
// loads only then.
import { lazy, Suspense, useState, type CSSProperties } from "react";
import { Icon } from "../../components/Icon.tsx";
import { useT } from "../../hooks.tsx";
import { useSocialT } from "./words.ts";

const PhotoViewer = lazy(() => import("../../components/PhotoViewer.tsx").then((m) => ({ default: m.PhotoViewer })));

export function PostPhoto({ src, width, height, author }: { src: string; width?: number | null; height?: number | null; author: string }) {
  const { t } = useSocialT();
  const app = useT();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const shape = width && height && width > 0 && height > 0 ? ({ "--photo-ratio": width / height } as CSSProperties) : undefined;
  const alt = t("photo_by", { name: author });
  if (failed) return <p className="photo-missing social-photo-missing" data-shape={shape ? "" : undefined} style={shape} role="img" aria-label={`${alt}: ${app("shop_photo_failed")}`}>{app("shop_photo_failed")}</p>;
  return (
    <>
      <button type="button" className="social-photo-open" data-shape={shape ? "" : undefined} style={shape} onClick={() => setOpen(true)} aria-label={t("photo_open", { name: author })} aria-haspopup="dialog">
        <img className="social-photo" src={src} alt="" width={width ?? undefined} height={height ?? undefined} loading="lazy" decoding="async" onError={() => setFailed(true)} />
        <span className="photo-expand" aria-hidden="true"><Icon name="expand" size={16} /></span>
      </button>
      {open && (
        <Suspense fallback={null}>
          <PhotoViewer images={[src]} start={0} alt={() => alt} onClose={() => setOpen(false)} t={app} />
        </Suspense>
      )}
    </>
  );
}
