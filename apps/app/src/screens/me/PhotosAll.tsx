// My photos, all of them (opened from Me's "View all", /c/<club>/photos): newest first in a masonry of columns, each
// photo in its own shape and loaded as it comes near. A tap opens it full screen (components/PhotoViewer.tsx: swipe or
// arrows between photos, zoom, pull down to close). Under each: where it is (in the Gallery, under review, hidden...)
// and, for one added to the Gallery, Delete; a post's photo has the way to its post (deleting the post takes it too).
import { lazy, Suspense, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useCurrentClub, useT } from "../../hooks.tsx";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { STATUS, useDeletePhoto, usePhotos, type MyPhoto } from "./photos-data.ts";
import "../../styles/me.css";

const PhotoViewer = lazy(() => import("../../components/PhotoViewer.tsx").then((m) => ({ default: m.PhotoViewer })));

type Filter = "all" | "posts" | "gallery";

export default function PhotosAllScreen() {
  const { config } = useCurrentClub();
  const t = useT(config);
  const list = usePhotos();
  const remove = useDeletePhoto();
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<number | null>(null);
  const data = list.data;
  const photos = data?.photos ?? [];
  const posts = photos.filter((ph) => ph.source === "post").length;
  const both = posts > 0 && posts < photos.length;
  const shown = photos.filter((ph) => filter === "all" || ph.source === (filter === "posts" ? "post" : "gallery"));
  // The viewer goes through the photos that have a picture (one the check refused has none), in the order shown.
  const viewable = shown.filter((ph) => ph.status !== "rejected");
  const alt = (ph: MyPhoto, i: number) => ph.caption || t("ph_photo_n", { n: i + 1, total: viewable.length });
  return (
    <div className="screen stack" data-screen="photos" data-state={data ? "ready" : list.isError ? "error" : "loading"}>
      <h1 className="page-title">{t("ph_title")}</h1>
      {!data ? (
        list.isError ? <LoadError onRetry={() => void list.refetch()} /> : <Bones spec="B44 C240 C240" />
      ) : photos.length === 0 ? (
        <p className="muted">{t("ph_empty")}</p>
      ) : (
        <>
          {both && (
            <div className="segmented" role="group" aria-label={t("ph_title")}>
              {(["all", "posts", "gallery"] as const).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {t(f === "all" ? "ph_filter_all" : f === "posts" ? "ph_filter_posts" : "ph_filter_gallery")}
                </button>
              ))}
            </div>
          )}
          <ul className="photo-masonry" data-testid="photos-all">
            {shown.map((ph) => {
              const [key, tone] = STATUS[ph.status];
              const at = viewable.indexOf(ph);
              const fromPost = ph.source === "post" && ph.postId !== null;
              return (
                <li key={ph.id} className="photo-masonry-item">
                  {at < 0 ? (
                    <div className="photo-blocked small">{t("ph_blocked_note")}</div>
                  ) : (
                    <button type="button" className="photo-masonry-open" aria-haspopup="dialog" aria-label={ph.caption ? `${t("ph_open_photo")}: ${ph.caption}` : t("ph_open_photo")} onClick={() => setOpen(at)}>
                      <img src={ph.thumbUrl} alt="" loading="lazy" decoding="async" onLoad={(e) => e.currentTarget.setAttribute("data-loaded", "")} />
                    </button>
                  )}
                  <div className="photo-foot">
                    {fromPost ? (
                      <Link to="/community/posts/$id" params={{ id: String(ph.postId) }} className={`small icon-line photo-${ph.status === "approved" ? "wait" : tone}`}>
                        <Icon name="comment" size={14} />{ph.status === "approved" ? t("ph_from_post") : t(key)}
                      </Link>
                    ) : (
                      <>
                        <span className={`small photo-${tone}`}>{t(key)}</span>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={t("ph_delete")}
                          disabled={remove.isPending && remove.variables === ph.id}
                          onClick={() => window.confirm(t("ph_delete_confirm")) && remove.mutate(ph.id)}
                        >
                          <Icon name="close" size={18} />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {open !== null && viewable.length > 0 && (
        <Suspense fallback={null}>
          <PhotoViewer images={viewable.map((ph) => ph.displayUrl)} start={Math.min(open, viewable.length - 1)} alt={(i) => alt(viewable[i], i)} onClose={() => setOpen(null)} t={t} />
        </Suspense>
      )}
    </div>
  );
}
