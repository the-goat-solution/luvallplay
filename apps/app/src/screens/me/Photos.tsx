// My photos on My profile: the library of every photo the person uploaded in
// the club, newest first: the photos of their posts (each opens its post, and
// goes with it) and the ones they added to the Gallery (with where they are:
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
import type { AppKey } from "@luvallplay/i18n/app";
import type { T } from "../../lib/messages.ts";
import { LoadError } from "../../components/LoadError.tsx";
import { useDeletePhoto, usePhotos, useSharePhoto, type PhotoStatus } from "./photos-data.ts";

type JobState = "preparing" | "checking" | PhotoStatus | "failed";
type Job = { name: string; preview: string; state: JobState };

const STATUS: Record<PhotoStatus, [AppKey, string]> = {
  approved: ["ph_status_approved", "ok"],
  needs_review: ["ph_status_review", "wait"],
  pending: ["ph_status_review", "wait"],
  rejected: ["ph_status_rejected", "bad"],
  hidden: ["ph_status_hidden", "bad"],
};

/** `onlyWhenOn`: Home with several clubs leaves out a club whose photo sharing isn't set up. */
export function PhotosCard({ t, playerId, onlyWhenOn = false }: { t: T; playerId: number; onlyWhenOn?: boolean }) {
  const titleId = useId();
  const list = usePhotos();
  const remove = useDeletePhoto();
  const share = useSharePhoto();
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [consent, setConsent] = useState(false);
  const [caption, setCaption] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<"all" | "posts" | "gallery">("all");
  const { config } = useCurrentClub();
  const data = list.data;
  if (!data) return list.isError ? <LoadError compact onRetry={() => void list.refetch()} /> : null;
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
  const posts = data.photos.filter((ph) => ph.source === "post").length;
  const both = posts > 0 && posts < data.photos.length;
  const shown = data.photos.filter((ph) => filter === "all" || ph.source === (filter === "posts" ? "post" : "gallery"));
  // Without the club feed, adding to the Gallery is the way in, so it stays open.
  const uploader = enabled && (adding || !feedOn);

  return (
    <section className="card stack" aria-labelledby={titleId} data-testid="my-photos">
      <ScopeTag />
      <h2 id={titleId}>{t("ph_title")}<InfoTip label={t("info_label")}>{t("ph_sub")}</InfoTip></h2>
      {/* The same photo store takes posts' photos and the Gallery's: without one, neither. */}
      {enabled && feedOn && (
        <div className="actions">
          <Link to="/community" hash="write" className="button button-primary">{t("ph_post_photo")}</Link>
          <button type="button" className="button" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>{t("ph_add_gallery")}</button>
        </div>
      )}
      {!enabled ? (
        <p className="muted">{t("ph_not_configured")}</p>
      ) : uploader ? (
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
      {both && (
        <div className="segmented" role="group" aria-label={t("ph_title")}>
          {(["all", "posts", "gallery"] as const).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(f === "all" ? "ph_filter_all" : f === "posts" ? "ph_filter_posts" : "ph_filter_gallery")}
            </button>
          ))}
        </div>
      )}
      {data.photos.length === 0 ? (
        <p className="muted">{t("ph_empty")}</p>
      ) : (
        <ul className="photo-grid">
          {shown.map((ph) => {
            const [key, tone] = STATUS[ph.status];
            if (ph.source === "post" && ph.postId !== null) {
              // A post's photo: it opens the post (deleting the post takes the photo with it).
              const note = ph.status === "approved" ? t("ph_from_post") : t(key);
              return (
                <li key={ph.id} className="photo-tile">
                  <Link to="/community/posts/$id" params={{ id: String(ph.postId) }} className="photo-link" aria-label={`${t("ph_open_post")}${ph.caption ? `: ${ph.caption}` : ""}`}>
                    {ph.status === "rejected" ? <div className="photo-blocked small">{t("ph_blocked_note")}</div> : <img src={ph.thumbUrl} alt="" loading="lazy" decoding="async" />}
                  </Link>
                  <div className="photo-foot">
                    <span className={`small photo-${ph.status === "approved" ? "wait" : tone} icon-line`}><Icon name="comment" size={14} />{note}</span>
                  </div>
                </li>
              );
            }
            return (
              <li key={ph.id} className="photo-tile">
                {ph.status === "rejected" ? <div className="photo-blocked small">{t("ph_blocked_note")}</div> : <img src={ph.thumbUrl} alt={ph.caption ?? ""} loading="lazy" decoding="async" />}
                <div className="photo-foot">
                  <span className={`small photo-${tone}`}>{t(key)}</span>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={t("ph_delete")}
                    disabled={remove.isPending && remove.variables === ph.id}
                    onClick={() => window.confirm(t("ph_delete_confirm")) && remove.mutate(ph.id)}
                  >
                    ×
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
