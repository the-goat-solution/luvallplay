// My photos on My profile: a compact card: the way to add a photo and a strip
// of the latest ones, with "View all" (screens/me/PhotosAll.tsx: every photo,
// newest first, in a masonry; the photos of their posts, which open their post
// and go with it, and the ones they added to the Gallery, with where they are:
// in the Gallery, under review, can't be shared, hidden; and delete).
//
// Photos are posted in the club feed (screens/social/Composer.tsx, which can
// add one to the Gallery too): "Post a photo" goes there. Adding straight to
// the Gallery stays, behind its own button, for a club without the feed or a
// batch of photos: take one or choose up to 20, a caption and the consent
// line, then each is prepared on the device (GPS removed, a display copy and
// a thumbnail made), uploaded straight to the club's photo store, and checked.
import { useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useCurrentClub } from "../../hooks.tsx";
import { ScopeTag } from "../../components/ClubTag.tsx";
import { Icon } from "../../components/Icon.tsx";
import { InfoTip } from "../../components/InfoTip.tsx";
import type { T } from "../../lib/messages.ts";
import { LoadError } from "../../components/LoadError.tsx";
import { failed } from "../../lib/load-state.ts";
import { PREVIEW, usePhotos, useSharePhoto, type PhotoStatus } from "./photos-data.ts";
import "../../styles/me.css";

type JobState = "preparing" | "checking" | PhotoStatus | "failed";
type Job = { name: string; preview: string; state: JobState };

/** `onlyWhenOn`: Home with several clubs leaves out a club whose photo sharing isn't set up. */
export function PhotosCard({ t, playerId, onlyWhenOn = false }: { t: T; playerId: number; onlyWhenOn?: boolean }) {
  const titleId = useId();
  const list = usePhotos();
  const share = useSharePhoto();
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [consent, setConsent] = useState(false);
  const [caption, setCaption] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const { config, slug } = useCurrentClub();
  const data = list.data;
  if (!data) return failed(list) ? <LoadError compact onRetry={() => void list.refetch()} /> : null;
  const enabled = data.uploadMode !== null;
  if (onlyWhenOn && !enabled && data.photos.length === 0) return null;

  const pick = (picked: FileList | null) => {
    if (!picked) return;
    setFiles(Array.from(picked).filter((f) => f.type.startsWith("image/")).slice(0, data.perDay));
    setJobs([]);
  };
  const setJob = (i: number, state: JobState) => setJobs((js) => js.map((j, k) => (k === i ? { ...j, state } : j)));
  const send = async () => {
    if (!consent || !files.length) return;
    setBusy(true);
    setJobs(files.map((f) => ({ name: f.name, preview: URL.createObjectURL(f), state: "preparing" })));
    for (const [i, file] of files.entries()) {
      try {
        setJob(i, "preparing");
        const status = await share(file, { playerId, index: i, caption, presigned: data.uploadMode === "presigned" });
        setJob(i, status);
      } catch {
        setJob(i, "failed");
      }
    }
    setBusy(false);
    setFiles([]);
    setCaption("");
    void list.refetch();
  };
  const jobLabel = (s: JobState) =>
    s === "preparing" ? t("ph_preparing") : s === "checking" ? t("ph_checking") : s === "approved" ? t("ph_done_shared") : s === "needs_review" || s === "pending" ? t("ph_done_review") : s === "rejected" || s === "hidden" ? t("ph_done_blocked") : t("ph_failed");

  const feedOn = !!config?.modules.includes("social");
  // The strip: the latest photos that can be shown (one the check refused has no picture to show).
  const shown = data.photos.filter((ph) => ph.status !== "rejected");
  const strip = shown.slice(0, PREVIEW);
  const rest = shown.length - strip.length;
  // Without the club feed, adding to the Gallery is the way in, so it stays open.
  const uploader = enabled && (adding || !feedOn);

  return (
    <section className="card stack" aria-labelledby={titleId} data-testid="my-photos">
      <ScopeTag />
      <div className="card-head">
        <h2 id={titleId}>{t("ph_title")}<InfoTip label={t("info_label")}>{t("ph_sub")}</InfoTip></h2>
        {data.photos.length > 0 && slug && (
          <Link to="/c/$club/photos" params={{ club: slug }} className="button button-quiet button-small" data-entry="photos">{t("ph_view_all", { n: data.photos.length })}<Icon name="arrowRight" size={18} /></Link>
        )}
      </div>
      {/* The same photo store takes posts' photos and the Gallery's: without one, neither. */}
      {enabled && feedOn && (
        <div className="actions">
          <Link to="/community" hash="write" className="button button-primary">{t("ph_post_photo")}</Link>
          <button type="button" className="button" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>{t("ph_add_gallery")}</button>
        </div>
      )}
      {uploader ? (
        <div className="stack-tight photo-uploader">
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e.target.files)} data-testid="photo-camera" />
          <input ref={library} type="file" accept="image/*" multiple hidden onChange={(e) => pick(e.target.files)} data-testid="photo-library" />
          <div className="actions">
            <button type="button" className="button" disabled={busy} onClick={() => camera.current?.click()}>{t("ph_take")}</button>
            <button type="button" className="button" disabled={busy} onClick={() => library.current?.click()}>{t("ph_choose")}</button>
          </div>
          {files.length > 0 && (
            <div className="stack-tight">
              <p className="small">{t("ph_count", { n: files.length })} · {t("ph_limit")}</p>
              <label className="field">
                <span>{t("ph_caption")}</span>
                <input maxLength={140} value={caption} onChange={(e) => setCaption(e.target.value)} />
              </label>
              <label className="choice">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span className="small">{t("ph_consent")}</span>
              </label>
              <div>
                <button type="button" className="button button-primary" disabled={!consent || busy} aria-busy={busy} onClick={() => void send()}>
                  {busy ? t("ph_uploading") : t("ph_upload", { n: files.length })}
                </button>
              </div>
            </div>
          )}
          {jobs.length > 0 && (
            <ul className="photo-jobs" aria-live="polite">
              {jobs.map((j, i) => (
                <li key={i}>
                  <img src={j.preview} alt="" />
                  <span className={`small photo-${j.state === "approved" ? "ok" : j.state === "failed" || j.state === "rejected" || j.state === "hidden" ? "bad" : "wait"}`}>{j.state === "approved" && <Icon name="check" size={14} />}{jobLabel(j.state)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      {data.photos.length === 0 ? (
        <p className="muted">{t("ph_empty")}</p>
      ) : (
        slug && (
          <ul className="photo-strip" aria-label={t("ph_title")}>
            {strip.map((ph) => (
              <li key={ph.id}>
                <Link to="/c/$club/photos" params={{ club: slug }} className="photo-strip-link" aria-label={ph.caption ? `${t("ph_open_photo")}: ${ph.caption}` : t("ph_open_photo")}>
                  <img src={ph.thumbUrl} alt="" width={72} height={72} loading="lazy" decoding="async" />
                </Link>
              </li>
            ))}
            {rest > 0 && (
              <li>
                <Link to="/c/$club/photos" params={{ club: slug }} className="photo-strip-link photo-strip-more" aria-label={t("ph_view_all", { n: data.photos.length })}>{t("ph_more", { n: rest })}</Link>
              </li>
            )}
          </ul>
        )
      )}
      {/* About adding photos only, so under the ones already there, not above them. */}
      {!enabled && <p className="muted small">{t("ph_not_configured")}</p>}
    </section>
  );
}
