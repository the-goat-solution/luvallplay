// The share sheet both "Share" pictures use, the rank card's (leaderboard/
// ShareRank.tsx) and an achievement's (player/AchievementShare.tsx), so they
// read the same, in the same order: the title (Back first where the sheet
// opened from something), the picture as it will be shared, a caption that is
// the person's to change (prefilled, up to 500 characters, as a post's), "Post
// to the club feed" (where the club has the feed, they have joined it and
// photos can be uploaded: the picture goes up like any post's photo, with its
// check, and the answer says honestly when a moderator looks first), "Share
// image…" (the phone's share sheet with the JPEG; in a browser that can't
// share files, a download), then Close.
//
// The caption is typed with the keyboard up: the sheet keeps above it
// (lib/keyboard-inset.ts, styles/share.css), so "Post" stays in reach.
// Loaded only when "Share" is tapped, with the sheet that uses it.
import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Icon } from "../../components/Icon.tsx";
import { useCurrentClub, useSession, useT } from "../../hooks.tsx";
import { canPostToFeed } from "../../lib/achievement-share.ts";
import { useKeyboardInset } from "../../lib/keyboard-inset.ts";
import { canShareImage, shareImage } from "../../lib/native/files.ts";
import { useArenaT } from "../arena/words.ts";
import { useAchT } from "../player/useAchT.ts";
import { uploadPostPhoto, useSocialActions, useSocialMe } from "./data.ts";
import "../../styles/social.css";
import "../../styles/share.css";

/** A post's words are at most this long (the composer's limit, Social's `limits.post`). */
const CAPTION_MAX = 500;

type Status = { kind: "idle" } | { kind: "busy" } | { kind: "done"; key: "share_posted" | "share_held" } | { kind: "error" };
export type Picture = { blob: Blob; url: string };

export function SharePicture({ title, picture, failed, alt, fileName, caption: prefill, onBack, backLabel, onClose }: {
  title: string;
  /** The drawn picture, null while it is being drawn. */
  picture: Picture | null;
  failed: boolean;
  alt: string;
  fileName: string;
  /** What the caption starts as. */
  caption: string;
  /** Back to what the sheet opened from, where there is something (an achievement's badge). */
  onBack?: () => void;
  backLabel?: string;
  onClose: () => void;
}) {
  const { slug, config } = useCurrentClub();
  const app = useT(config);
  const { t } = useAchT();
  const { t: arena } = useArenaT();
  const id = useId();
  const social = useSocialMe();
  const { post } = useSocialActions();
  const queryClient = useQueryClient();
  const playerId = useSession().data?.player.id ?? null;
  const space = social.state === "on" ? social.data?.clubs.find((s) => s.slug === slug) ?? null : null;
  const mode = social.data?.photoUpload ?? null;
  const canPost = canPostToFeed({ socialOn: social.state === "on", space, photoMode: mode, playerId });
  const max = social.data?.limits.post ?? CAPTION_MAX;
  // Theirs once they type; until then what the sheet starts it as (which can arrive after the sheet opens).
  const [typed, setCaption] = useState<string | null>(null);
  const caption = typed ?? prefill;
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const heading = useRef<HTMLHeadingElement>(null);
  const busy = status.kind === "busy";
  useKeyboardInset();
  useEffect(() => heading.current?.focus(), []);

  const toFeed = async () => {
    if (!picture || !space || !mode || playerId === null) return;
    setStatus({ kind: "busy" });
    try {
      const photo = await uploadPostPhoto(space.id, playerId, new File([picture.blob], fileName, { type: "image/jpeg" }), mode);
      if (photo.status === "rejected") throw new Error("rejected");
      const r = await post.mutateAsync({ clubId: space.id, body: caption.trim() || null, photoId: photo.id });
      void queryClient.invalidateQueries({ queryKey: ["photos"] });
      setStatus({ kind: "done", key: r.post.state === "held" ? "share_held" : "share_posted" });
    } catch {
      setStatus({ kind: "error" });
    }
  };
  const more = async () => {
    if (!picture) return;
    try {
      await shareImage(fileName, picture.blob);
      // Clear an earlier error only: a "Posted" stays, so the post button can't come back.
      setStatus((s) => (s.kind === "error" ? { kind: "idle" } : s));
    } catch {
      setStatus({ kind: "error" });
    }
  };

  return (
    <div className="stack share-rank share-picture">
      <div className="share-head">
        {onBack && <button type="button" className="icon-button" aria-label={backLabel} onClick={onBack}><Icon name="chevronLeft" size={22} /></button>}
        <h2 ref={heading} tabIndex={-1}>{title}</h2>
      </div>
      <figure className="share-rank-preview">
        {picture ? (
          <img src={picture.url} width={1080} height={1350} alt={alt} />
        ) : failed ? (
          <p className="notice notice-error" role="alert">{app("share_failed")}</p>
        ) : (
          <div className="share-rank-wait" aria-busy="true"><span className="muted small">{app("share_making")}</span></div>
        )}
      </figure>
      {canPost && status.kind !== "done" && (
        <label className="field">
          {t("caption")}
          <textarea value={caption} maxLength={max} rows={2} disabled={busy} onChange={(e) => setCaption(e.target.value)} aria-describedby={`${id}-caption`} />
          <span className="field-hint muted small" id={`${id}-caption`}>{t("caption_hint")}</span>
        </label>
      )}
      <div className="share-rank-actions">
        {canPost && status.kind !== "done" && (
          <button type="button" className="button button-accent" disabled={!picture || busy} onClick={() => void toFeed()}>
            <Icon name="comment" size={20} />
            {busy ? app("share_posting") : app("share_feed")}
          </button>
        )}
        <button type="button" className="button" disabled={!picture || busy} onClick={() => void more()}>
          <Icon name="share" size={20} />
          {canShareImage() ? t("share_image") : t("download_image")}
        </button>
      </div>
      <p className="small" role="status" aria-live="polite">
        {status.kind === "done" ? (
          <span className="icon-line"><Icon name="check" size={16} />{app(status.key)}</span>
        ) : status.kind === "error" ? (
          <span className="social-over">{app("share_failed")}</span>
        ) : null}
      </p>
      <div><button type="button" className="button button-quiet" onClick={onClose}>{arena("card_close")}</button></div>
    </div>
  );
}
