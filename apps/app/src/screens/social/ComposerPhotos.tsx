// The composer's photos (Composer.tsx): a row of small previews in the order
// they will show, each with how it is doing (uploading, with how far when the
// store says; waiting to be checked; refused; failed, with Try again), a ×
// to remove it (or stop it while it uploads), and earlier/later to put it in
// order (the first is marked First). A move or a removal is said aloud, and
// the focus stays with the photo that moved (or goes to the next one).
import { useRef, useState } from "react";
import { Icon } from "../../components/Icon.tsx";
import { useT } from "../../hooks.tsx";
import { movePhoto, type ComposerPhoto } from "./post-photos.ts";
import { useSocialT } from "./words.ts";
import "../../styles/composer-photos.css";

type Props = {
  photos: ComposerPhoto[];
  cap: number;
  disabled: boolean;
  /** Said under the photos: some picked didn't fit. */
  note: string | null;
  onMove: (photos: ComposerPhoto[]) => void;
  onRetry: (photo: ComposerPhoto, index: number) => void;
  onRemove: (photo: ComposerPhoto) => void;
};

export function ComposerPhotos({ photos, cap, disabled, note, onMove, onRetry, onRemove }: Props) {
  const { t } = useSocialT();
  const app = useT();
  const list = useRef<HTMLUListElement>(null);
  const [said, setSaid] = useState("");
  const total = photos.length;
  const several = cap > 1;

  /** After the list changes: the focus to this photo's control, or the first one there is. */
  const focusLater = (key: string | null, control: "earlier" | "later" | "remove") => {
    window.requestAnimationFrame(() => {
      const root = list.current;
      if (!root) return;
      const item = key ? root.querySelector<HTMLElement>(`[data-key="${key}"]`) : null;
      // At either end its own move is off: the other one (a photo moved to the end can still go back).
      const other = control === "earlier" ? "later" : control === "later" ? "earlier" : "remove";
      const want = item?.querySelector<HTMLButtonElement>(`[data-control="${control}"]:not(:disabled)`)
        ?? item?.querySelector<HTMLButtonElement>(`[data-control="${other}"]:not(:disabled)`)
        ?? item?.querySelector<HTMLButtonElement>("button:not(:disabled)")
        ?? root.querySelector<HTMLButtonElement>("button:not(:disabled)");
      want?.focus();
    });
  };

  const move = (i: number, to: number) => {
    const p = photos[i];
    if (!p) return;
    onMove(movePhoto(photos, i, to));
    setSaid(t("compose_photo_moved", { n: i + 1, to: to + 1 }));
    focusLater(p.key, to < i ? "earlier" : "later");
  };

  const remove = (i: number) => {
    const p = photos[i];
    if (!p) return;
    const next = photos[i + 1] ?? photos[i - 1] ?? null;
    onRemove(p);
    setSaid(t("compose_photo_removed"));
    focusLater(next?.key ?? null, "remove");
  };

  const status = (p: ComposerPhoto) =>
    p.state === "uploading" ? (p.progress !== undefined && p.progress > 0 && p.progress < 100 ? `${t("compose_photo_uploading")} ${p.progress}%` : t("compose_photo_uploading"))
    : p.state === "needs_review" ? t("compose_photo_waiting")
    : p.state === "failed" ? t(p.limit ? "compose_photo_limit_short" : "compose_photo_failed")
    : p.state === "rejected" ? t("compose_photo_refused")
    : null;

  return (
    <div className="social-composer-photos" role="group" aria-label={t("compose_photos_label")}>
      {total > 0 && (
        <ul ref={list} className="social-composer-strip">
          {photos.map((p, i) => {
            const line = status(p);
            const bad = p.state === "failed" || p.state === "rejected";
            const canRetry = p.state === "failed" && !p.limit;
            // Only a photo that is in can be put in order: one that failed is tried again or removed first.
            const canMove = several && total > 1 && (p.state === "approved" || p.state === "needs_review");
            return (
              <li key={p.key} className="social-composer-thumb" data-state={p.state} data-key={p.key}>
                <span className="social-composer-frame">
                  <img src={p.preview} alt={t("compose_photo_n_alt", { n: i + 1, total })} />
                  {i === 0 && several && total > 1 && p.state !== "rejected" && <span className="social-composer-first">{t("compose_photo_first")}</span>}
                  {p.state === "uploading" && (
                    <span className="social-composer-progress" aria-hidden="true" style={p.progress !== undefined ? { inlineSize: `${p.progress}%` } : undefined} data-known={p.progress !== undefined ? "" : undefined} />
                  )}
                  <button
                    type="button"
                    className="icon-button social-composer-photo-remove"
                    aria-label={t(p.state === "uploading" ? "compose_photo_cancel_n" : "compose_photo_remove_n", { n: i + 1 })}
                    disabled={disabled}
                    data-control="remove"
                    onClick={() => remove(i)}
                  >
                    <Icon name="close" size={18} />
                  </button>
                </span>
                {canRetry || canMove ? (
                  <span className="social-composer-tools">
                    {canRetry && (
                      <button type="button" className="button button-quiet button-small" aria-label={t("compose_photo_retry", { n: i + 1 })} disabled={disabled} onClick={() => onRetry(p, i)}>
                        {app("retry")}
                      </button>
                    )}
                    {canMove && (
                      <>
                        <button type="button" className="icon-button" aria-label={t("compose_photo_earlier", { n: i + 1 })} disabled={disabled || i === 0} data-control="earlier" onClick={() => move(i, i - 1)}>
                          <Icon name="chevronLeft" size={18} />
                        </button>
                        <button type="button" className="icon-button" aria-label={t("compose_photo_later", { n: i + 1 })} disabled={disabled || i === total - 1} data-control="later" onClick={() => move(i, i + 1)}>
                          <Icon name="chevronRight" size={18} />
                        </button>
                      </>
                    )}
                  </span>
                ) : null}
                {line && <span className={`small social-composer-state ${bad ? "social-over" : "muted"}`}>{line}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {several && <p className="muted small">{t("compose_photos_hint", { n: cap })}</p>}
      {note && <p className="notice small" role="status">{note}</p>}
      {photos.some((p) => p.limit) && <p className="notice notice-error small">{t("compose_photo_limit")}</p>}
      <p className="visually-hidden" aria-live="polite">{said}</p>
      {/* What became of each photo once it is up, said as it changes (not each step of an upload). */}
      <p className="visually-hidden" aria-live="polite">
        {photos.flatMap((p, i) => (p.state !== "uploading" && status(p) ? [t("carousel_slide", { n: i + 1, total }) + ": " + status(p)] : [])).join(". ")}
      </p>
    </div>
  );
}
